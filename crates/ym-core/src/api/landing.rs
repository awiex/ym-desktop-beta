use std::collections::{HashMap, HashSet};

use reqwest::Method;
use serde::Serialize;
use serde_json::Value;
use tracing::warn;

use super::{Track, YandexMusicClient, pin_flag};
use crate::config::{API_BASE_URL, DESKTOP_CLIENT_HEADER};
use crate::error::ApiError;

const LANDING_BASE: &str = "https://api.music.yandex.net";
const BLOCKS: &str =
    "personalplaylists,promotions,new-releases,new-playlists,mixes,chart,playlists";
const MAX_FALLBACK_CARDS: usize = 24;
const FULL_CHART_SIZE: usize = 100;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LandingFeed {
    personal: Vec<LandingCard>,
    releases: Vec<LandingCard>,
    chart: Vec<ChartTrack>,
    #[serde(skip_serializing_if = "Option::is_none")]
    recap_campaign: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    recap_title: Option<String>,
}

impl LandingFeed {
    pub fn recap_campaign(&self) -> Option<&str> {
        self.recap_campaign.as_deref()
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LandingCard {
    title: String,
    description: Option<String>,
    cover_uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    is_pinned: Option<bool>,
    target: CardTarget,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum CardTarget {
    Album { id: String },
    Playlist { uid: u64, playlist_kind: u64 },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChartTrack {
    track: Track,
    position: u64,
    progress: Option<String>,
    shift: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum PlaylistLink {
    Uuid(String),
    OwnerName { name: String, kind: u64 },
}

enum CardReference {
    Target(CardTarget),
    PlaylistLink(PlaylistLink),
}

struct LinkedCard {
    link: PlaylistLink,
    title: String,
    description: Option<String>,
    cover_uri: Option<String>,
    is_pinned: Option<bool>,
}

#[derive(Default)]
struct ParsedLanding {
    feed: LandingFeed,
    personal_links: Vec<LinkedCard>,
    release_links: Vec<LinkedCard>,
    has_new_albums: bool,
    has_new_playlists: bool,
}

impl YandexMusicClient {
    pub(super) fn landing_request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        let base = if self.base_url == API_BASE_URL {
            LANDING_BASE
        } else {
            &self.base_url
        };
        self.authed_url_request(method, format!("{base}{path}"))
            .header("X-Yandex-Music-Client", DESKTOP_CLIENT_HEADER)
    }

    pub async fn get_landing_feed(&self) -> Result<LandingFeed, ApiError> {
        self.get_landing_feed_with_preview(|_| {}).await
    }

    pub(crate) async fn get_landing_feed_with_preview(
        &self,
        preview: impl FnOnce(LandingFeed),
    ) -> Result<LandingFeed, ApiError> {
        let landing = self
            .send_raw_value(
                self.landing_request(Method::GET, "/landing3")
                    .query(&[("blocks", BLOCKS)]),
            )
            .await;
        if let Err(error) = &landing {
            warn!("не удалось получить главную страницу: {error}");
        }
        let mut parsed = landing.as_ref().map(parse_landing).unwrap_or_default();
        if !parsed.feed.personal.is_empty()
            || !parsed.feed.releases.is_empty()
            || !parsed.feed.chart.is_empty()
        {
            preview(parsed.feed.clone());
        }
        let (chart, albums, playlists, personal) = tokio::join!(
            self.landing_fallback(parsed.feed.chart.len() < FULL_CHART_SIZE, "/landing3/chart"),
            self.landing_fallback(!parsed.has_new_albums, "/landing3/new-releases"),
            self.landing_fallback(!parsed.has_new_playlists, "/landing3/new-playlists"),
            self.landing_fallback(
                parsed.feed.personal.is_empty(),
                "/landing-blocks/personal-playlists"
            ),
        );
        if let Some(chart) = chart {
            let full = chart_tracks(array(&chart["chart"]["tracks"]).iter());
            if full.len() > parsed.feed.chart.len() {
                parsed.feed.chart = full;
            }
        }
        if let Some(personal) = personal {
            let mut ignored_recap = None;
            collect_cards(
                array(&personal["items"])
                    .iter()
                    .chain(array(&personal["entities"])),
                &mut parsed.feed.personal,
                &mut parsed.personal_links,
                &mut ignored_recap,
            );
            if parsed.feed.recap_campaign.is_none()
                && let Some((campaign, title)) = ignored_recap
            {
                parsed.feed.recap_campaign = Some(campaign);
                parsed.feed.recap_title = Some(title);
            }
        }
        let (new_albums, new_playlists, personal_cards, release_cards) = tokio::join!(
            self.landing_albums(albums.as_ref()),
            self.landing_playlists(playlists.as_ref()),
            self.resolve_landing_links(parsed.personal_links),
            self.resolve_landing_links(parsed.release_links),
        );
        parsed.feed.personal.extend(personal_cards);
        parsed.feed.releases.extend(
            new_albums
                .into_iter()
                .chain(new_playlists)
                .chain(release_cards),
        );
        deduplicate_cards(&mut parsed.feed.personal);
        deduplicate_cards(&mut parsed.feed.releases);

        if parsed.feed.personal.is_empty()
            && parsed.feed.releases.is_empty()
            && parsed.feed.chart.is_empty()
        {
            landing?;
            return Err(ApiError::ServerMessage(
                "Яндекс Музыка не вернула данные для этого раздела".into(),
            ));
        }
        Ok(parsed.feed)
    }

    async fn landing_fallback(&self, needed: bool, path: &str) -> Option<Value> {
        if !needed {
            return None;
        }
        self.send_raw_value(self.landing_request(Method::GET, path))
            .await
            .inspect_err(|error| warn!("не удалось получить {path}: {error}"))
            .ok()
    }

    async fn landing_albums(&self, response: Option<&Value>) -> Vec<LandingCard> {
        let Some(response) = response else {
            return Vec::new();
        };
        let releases = array(&response["newReleases"]);
        let ids: Vec<_> = releases
            .iter()
            .filter_map(numeric_id)
            .take(MAX_FALLBACK_CARDS)
            .collect();
        let mut cards: Vec<_> = releases.iter().filter_map(album_card).collect();
        if !ids.is_empty() {
            let query = ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
            if let Ok(value) = self
                .send_raw_value(
                    self.landing_request(Method::GET, "/albums")
                        .query(&[("albumIds", query)]),
                )
                .await
                .inspect_err(|error| warn!("не удалось получить карточки новых альбомов: {error}"))
            {
                let mut by_id: HashMap<_, _> = array(&value)
                    .iter()
                    .filter_map(album_card)
                    .filter_map(|card| match &card.target {
                        CardTarget::Album { id } => Some((id.parse::<u64>().ok()?, card)),
                        _ => None,
                    })
                    .collect();
                cards.extend(ids.into_iter().filter_map(|id| by_id.remove(&id)));
            }
        }
        cards
    }

    async fn landing_playlists(&self, response: Option<&Value>) -> Vec<LandingCard> {
        let Some(response) = response else {
            return Vec::new();
        };
        let playlists = array(&response["newPlaylists"]);
        let mut cards: Vec<_> = playlists.iter().filter_map(playlist_card).collect();
        let keys: Vec<_> = playlists
            .iter()
            .filter_map(playlist_target)
            .take(MAX_FALLBACK_CARDS)
            .collect();
        if !keys.is_empty() && cards.len() < keys.len() {
            let ids = keys
                .iter()
                .filter_map(|key| match key {
                    CardTarget::Playlist { uid, playlist_kind } => {
                        Some(format!("{uid}:{playlist_kind}"))
                    }
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join(",");
            if let Ok(value) = self
                .send_raw_value(
                    self.landing_request(Method::POST, "/playlists/list")
                        .form(&[("playlistIds", ids)]),
                )
                .await
                .inspect_err(|error| {
                    warn!("не удалось получить карточки редакционных плейлистов: {error}")
                })
            {
                let mut by_key: HashMap<_, _> = array(&value)
                    .iter()
                    .filter_map(playlist_card)
                    .map(|card| (card.target.clone(), card))
                    .collect();
                cards.extend(keys.iter().filter_map(|key| by_key.remove(key)));
            }
        }
        cards
    }

    async fn resolve_landing_links(&self, cards: Vec<LinkedCard>) -> Vec<LandingCard> {
        let mut tasks = tokio::task::JoinSet::new();
        let mut seen = HashSet::new();
        for (index, card) in cards
            .into_iter()
            .enumerate()
            .filter(|(_, card)| seen.insert(card.link.clone()))
            .take(MAX_FALLBACK_CARDS)
        {
            let api = self.clone();
            tasks.spawn(async move {
                let path = match &card.link {
                    PlaylistLink::Uuid(id) => format!("/playlist/{id}"),
                    PlaylistLink::OwnerName { name, kind } => {
                        format!("/users/{name}/playlists/{kind}")
                    }
                };
                let value = api.landing_fallback(true, &path).await?;
                let mut resolved = playlist_card(value.get("playlist").unwrap_or(&value))?;
                resolved.title = card.title;
                resolved.description = card.description.or(resolved.description);
                resolved.cover_uri = card.cover_uri.or(resolved.cover_uri);
                resolved.is_pinned = card.is_pinned.or(resolved.is_pinned);
                Some((index, resolved))
            });
        }
        let mut resolved: Vec<_> = tasks.join_all().await.into_iter().flatten().collect();
        resolved.sort_by_key(|(index, _)| *index);
        resolved.into_iter().map(|(_, card)| card).collect()
    }
}

fn parse_landing(value: &Value) -> ParsedLanding {
    let mut landing = ParsedLanding::default();
    for block in array(&value["blocks"]) {
        let entities = array(&block["entities"]);
        let mut discovered_recap = None;
        match block["type"].as_str() {
            Some("personalplaylists" | "personal-playlists" | "mixes") => collect_cards(
                entities.iter(),
                &mut landing.feed.personal,
                &mut landing.personal_links,
                &mut discovered_recap,
            ),
            Some("chart") => landing.feed.chart.extend(chart_tracks(entities.iter())),
            Some(kind @ ("new-releases" | "new-playlists" | "promotions" | "playlists")) => {
                let start = landing.feed.releases.len();
                collect_cards(
                    entities.iter(),
                    &mut landing.feed.releases,
                    &mut landing.release_links,
                    &mut discovered_recap,
                );
                let cards = &landing.feed.releases[start..];
                landing.has_new_albums |= kind == "new-releases"
                    && cards
                        .iter()
                        .any(|card| matches!(card.target, CardTarget::Album { .. }));
                landing.has_new_playlists |= kind == "new-playlists"
                    && cards
                        .iter()
                        .any(|card| matches!(card.target, CardTarget::Playlist { .. }));
            }
            _ => {}
        }
        if landing.feed.recap_campaign.is_none()
            && let Some((campaign, title)) = discovered_recap
        {
            landing.feed.recap_campaign = Some(campaign);
            landing.feed.recap_title = Some(title);
        }
    }
    sort_chart(&mut landing.feed.chart);
    landing
}

fn collect_cards<'a>(
    entities: impl Iterator<Item = &'a Value>,
    cards: &mut Vec<LandingCard>,
    links: &mut Vec<LinkedCard>,
    recap: &mut Option<(String, String)>,
) {
    for entity in entities {
        let data = entity
            .get("data")
            .or_else(|| entity.get("payload"))
            .unwrap_or(entity);
        let original = data
            .get("playlist")
            .or_else(|| data.get("album"))
            .or_else(|| data.get("data"))
            .unwrap_or(data);
        let mut card = if matches!(entity["type"].as_str(), Some("album" | "album_item"))
            || data.get("album").is_some()
        {
            album_card(original)
        } else {
            playlist_card(original)
        };
        if let Some(card) = &mut card {
            if card.description.is_none() {
                card.description = text(data, &["previewDescription", "description"]);
            }
            if card.is_pinned.is_none() {
                card.is_pinned = pin_flag(data).or_else(|| pin_flag(entity));
            }
        }
        if let Some(card) = card {
            cards.push(card);
            continue;
        }
        let Some(title) = text(data, &["title", "heading", "name"]) else {
            continue;
        };
        let Some(url) = text(data, &["url", "urlScheme", "link"]) else {
            continue;
        };
        let description = text(
            data,
            &["descriptionFormatted", "description", "text", "subtitle"],
        );
        let cover_uri = image(data);
        let is_pinned = pin_flag(data).or_else(|| pin_flag(entity));
        match link_target(&url) {
            Some(CardReference::Target(target)) => cards.push(LandingCard {
                title,
                description,
                cover_uri,
                is_pinned,
                target,
            }),
            Some(CardReference::PlaylistLink(link)) => links.push(LinkedCard {
                link,
                title,
                description,
                cover_uri,
                is_pinned,
            }),
            None => {
                if recap.is_none()
                    && let Some(super::slides::ParsedMusicLink::SlidesSpecial(campaign)) =
                        super::slides::parse_music_link(&url)
                {
                    *recap = Some((campaign, title));
                }
            }
        }
    }
}

fn link_target(value: &str) -> Option<CardReference> {
    let path = value
        .strip_prefix("https://music.yandex.ru/")
        .or_else(|| value.strip_prefix("https://music.yandex.com/"))
        .or_else(|| value.strip_prefix("yandexmusic://"))
        .or_else(|| value.strip_prefix('/'))?;
    let path = path.split(['?', '#']).next()?.trim_matches('/');
    let parts: Vec<_> = path.split('/').collect();
    let safe_segment = |segment: &str| {
        !segment.is_empty()
            && segment != "."
            && segment != ".."
            && segment
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
    };
    match parts.as_slice() {
        ["album", id] => Some(CardReference::Target(CardTarget::Album {
            id: id.parse::<u64>().ok()?.to_string(),
        })),
        ["users", name, "playlists", kind] => {
            let playlist_kind = kind.parse().ok()?;
            if let Ok(uid) = name.parse() {
                Some(CardReference::Target(CardTarget::Playlist {
                    uid,
                    playlist_kind,
                }))
            } else if safe_segment(name) {
                Some(CardReference::PlaylistLink(PlaylistLink::OwnerName {
                    name: (*name).into(),
                    kind: playlist_kind,
                }))
            } else {
                None
            }
        }
        ["playlists" | "playlist", id] if safe_segment(id) => Some(CardReference::PlaylistLink(
            PlaylistLink::Uuid((*id).into()),
        )),
        _ => None,
    }
}

fn chart_tracks<'a>(items: impl Iterator<Item = &'a Value>) -> Vec<ChartTrack> {
    let mut tracks: Vec<_> = items
        .enumerate()
        .filter_map(|(index, item)| {
            let data = item.get("data").unwrap_or(item);
            let node = data.get("track").unwrap_or(data);
            let track: Track = serde_json::from_value(node.clone()).ok()?;
            if track.id.is_empty() || track.title.is_empty() {
                return None;
            }
            let chart = data
                .get("chart")
                .or_else(|| node.get("chart"))
                .unwrap_or(&Value::Null);
            Some(ChartTrack {
                track,
                position: numeric_id(&chart["position"]).unwrap_or(index as u64 + 1),
                progress: text(chart, &["progress"]),
                shift: chart["shift"]
                    .as_i64()
                    .or_else(|| chart["shift"].as_str()?.parse().ok()),
            })
        })
        .collect();
    sort_chart(&mut tracks);
    tracks
}

fn sort_chart(tracks: &mut Vec<ChartTrack>) {
    tracks.sort_by_key(|item| item.position);
    let mut seen = HashSet::new();
    tracks.retain(|item| seen.insert(item.track.id.clone()));
}

fn album_card(value: &Value) -> Option<LandingCard> {
    let id = numeric_id(&value["id"])?;
    let artists: Vec<_> = array(&value["artists"])
        .iter()
        .filter_map(|artist| artist["name"].as_str())
        .collect();
    Some(LandingCard {
        title: text(value, &["title"])?,
        description: (!artists.is_empty())
            .then(|| artists.join(", "))
            .or_else(|| text(value, &["description"])),
        cover_uri: image(value),
        is_pinned: pin_flag(value),
        target: CardTarget::Album { id: id.to_string() },
    })
}

fn playlist_card(value: &Value) -> Option<LandingCard> {
    Some(LandingCard {
        title: text(value, &["title"])?,
        description: text(
            value,
            &["descriptionFormatted", "description", "previewDescription"],
        ),
        cover_uri: image(value),
        is_pinned: pin_flag(value),
        target: playlist_target(value)?,
    })
}

fn playlist_target(value: &Value) -> Option<CardTarget> {
    let uid = numeric_id(&value["uid"]).or_else(|| numeric_id(&value["owner"]["uid"]))?;
    let playlist_kind = numeric_id(&value["kind"])?;
    Some(CardTarget::Playlist { uid, playlist_kind })
}

fn numeric_id(value: &Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| value.as_str()?.parse().ok())
        .filter(|&id| id > 0)
}

fn text(value: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|key| {
            value
                .get(key)?
                .as_str()
                .map(str::trim)
                .filter(|text| !text.is_empty())
        })
        .map(str::to_owned)
}

fn image(value: &Value) -> Option<String> {
    text(value, &["coverUri"])
        .or_else(|| text(&value["cover"], &["uri"]))
        .or_else(|| {
            text(
                value,
                &[
                    "ogImage",
                    "backgroundImageUri",
                    "backgroundImageUrl",
                    "imageUrl",
                    "image",
                    "downloadImage",
                ],
            )
        })
        .or_else(|| {
            value["cover"]["itemsUri"]
                .get(0)?
                .as_str()
                .map(str::to_owned)
        })
        .or_else(|| text(&value["image"], &["uri", "url"]))
}

fn array(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn deduplicate_cards(cards: &mut Vec<LandingCard>) {
    let mut targets = HashSet::new();
    cards.retain(|card| targets.insert(card.target.clone()));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    use tokio::net::TcpListener;

    #[test]
    fn parses_generated_playlists_and_mixed_entities_without_inventing_cards() {
        let landing = parse_landing(&json!({"blocks": [
            {"type": "personal-playlists", "entities": [
                {"type": "personal-playlist", "data": {"type": "neverHeard", "previewDescription": "Подборка для вас",
                  "data": {"title": "Дежавю", "owner": {"uid": "7"}, "kind": "19", "cover": {"uri": "example.test/%%"}}}},
                {"type": "personal-playlist", "data": null}
            ]},
            {"type": "mixes", "entities": [
                {"type": "mix-link", "data": {"title": "Плейлист дня", "url": "/users/7/playlists/8"}},
                {"type": "mix-link", "data": {"title": "Ссылка", "url": "https://example.test/album/2"}},
                {"type": "mix-link", "data": {"title": "Неверный владелец", "url": "/users/../playlists/3"}}
            ]},
            {"type": "new-releases", "entities": [{"type": "album", "data": {"id": 21, "title": "Новый альбом"}}]},
            {"type": "promotions", "entities": [{"type": "promotion", "data": {"heading": "Подборка редакции", "url": "/playlists/pl.example"}}]},
            {"type": "chart", "entities": [
                {"type": "chart-item", "data": {"track": {"id": 4, "title": "Четвёртый"}, "chart": {"position": "4", "shift": -1}}},
                {"type": "chart-item", "data": {"track": {"id": "1", "title": "Лидер"}, "chart": {"position": 1, "progress": "new"}}},
                {"type": "chart-item", "data": {"track": {"id": "1", "title": "Лидер"}, "chart": {"position": 5}}},
                {"type": "chart-item", "data": {}}
            ]}
        ]}));
        assert_eq!(landing.feed.personal.len(), 2);
        assert_eq!(
            landing.feed.personal[0].description.as_deref(),
            Some("Подборка для вас")
        );
        assert_eq!(
            landing.feed.personal[0].cover_uri.as_deref(),
            Some("example.test/%%")
        );
        assert_eq!(
            landing.feed.personal[0].target,
            CardTarget::Playlist {
                uid: 7,
                playlist_kind: 19
            }
        );
        assert!(landing.has_new_albums);
        assert_eq!(
            landing.release_links[0].link,
            PlaylistLink::Uuid("pl.example".into())
        );
        assert_eq!(
            landing
                .feed
                .chart
                .iter()
                .map(|row| row.position)
                .collect::<Vec<_>>(),
            [1, 4]
        );
        assert_eq!(landing.feed.chart[0].progress.as_deref(), Some("new"));
        assert_eq!(landing.feed.chart[1].shift, Some(-1));
    }

    #[test]
    fn parses_is_pinned_and_pinned_flags_on_cards() {
        let landing = parse_landing(&json!({"blocks": [
            {"type": "personal-playlists", "entities": [
                {"type": "personal-playlist", "data": {"data": {"title": "Закреплённый микс", "owner": {"uid": 10}, "kind": 101, "isPinned": true}}}
            ]},
            {"type": "new-releases", "entities": [
                {"type": "album", "data": {"id": 55, "title": "Закреплённый альбом", "pinned": true}},
                {"type": "album", "data": {"id": 56, "title": "Обычный альбом"}}
            ]}
        ]}));
        assert_eq!(landing.feed.personal[0].is_pinned, Some(true));
        assert_eq!(landing.feed.releases[0].is_pinned, Some(true));
        assert_eq!(landing.feed.releases[1].is_pinned, None);
    }

    #[tokio::test]
    async fn fills_empty_blocks_and_expands_the_chart_through_live_request_paths() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));
        let server = tokio::spawn(async move {
            for _ in 0..6 {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut request = String::new();
                socket.read_line(&mut request).await.unwrap();
                let mut len = 0;
                loop {
                    let mut line = String::new();
                    socket.read_line(&mut line).await.unwrap();
                    if line == "\r\n" || line.is_empty() {
                        break;
                    }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        len = value.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; len];
                socket.read_exact(&mut body).await.unwrap();
                let endpoint = request.split_ascii_whitespace().nth(1).unwrap();
                let result = match endpoint.split('?').next().unwrap() {
                    "/landing3" => {
                        assert!(endpoint.contains(&BLOCKS.replace(',', "%2C")));
                        json!({"blocks": [
                            {"type":"personal-playlists","entities":[{"data":{"title":"Плейлист дня","uid":9,"kind":5}}]},
                            {"type":"chart","entities":[{"data":{"track":{"id":1,"title":"Первый"},"chart":{"position":1}}}]}
                        ]})
                    }
                    "/landing3/chart" => json!({"chart":{"tracks":[
                        {"track":{"id":1,"title":"Первый"},"chart":{"position":1}},
                        {"track":{"id":2,"title":"Второй"},"chart":{"position":2}}
                    ]}}),
                    "/landing3/new-releases" => json!({"newReleases": [8, 7]}),
                    "/landing3/new-playlists" => json!({"newPlaylists": [{"uid":11,"kind":12}]}),
                    "/albums" => {
                        assert!(endpoint.contains("albumIds=8%2C7"));
                        json!([{"id":7,"title":"Седьмой"},{"id":8,"title":"Восьмой"}])
                    }
                    "/playlists/list" => {
                        assert!(request.starts_with("POST "));
                        assert_eq!(body, b"playlistIds=11%3A12");
                        json!([{"uid":11,"kind":12,"title":"Подборка редакции"}])
                    }
                    _ => panic!("unexpected endpoint {endpoint}"),
                };
                let body = json!({"result":result}).to_string();
                socket.write_all(format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()
                ).as_bytes()).await.unwrap();
            }
        });
        let feed = api.get_landing_feed().await.unwrap();
        assert_eq!(feed.personal[0].title, "Плейлист дня");
        assert_eq!(feed.chart.len(), 2);
        assert_eq!(
            feed.releases
                .iter()
                .map(|card| card.title.as_str())
                .collect::<Vec<_>>(),
            ["Восьмой", "Седьмой", "Подборка редакции"]
        );
        tokio::time::timeout(std::time::Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
    }
}
