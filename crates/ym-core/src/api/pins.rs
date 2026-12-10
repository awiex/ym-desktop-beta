use std::collections::{HashMap, HashSet};

use reqwest::Method;
use serde::Serialize;
use serde_json::{Value, json};

use super::{YandexMusicClient, extract_json_id, pin_flag};
use crate::api::models::WaveFilters;
use crate::error::ApiError;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarPin {
    kind: &'static str,
    id: String,
    owner_uid: Option<u64>,
    title: Option<String>,
    cover_uri: Option<String>,
    subtitle: Option<String>,
    colors: Vec<String>,
    seeds: Vec<String>,
    filters: Option<WaveFilters>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinSnapshot {
    pins: Option<Vec<SidebarPin>>,
    supplemental: Vec<SidebarPin>,
}

impl YandexMusicClient {
    pub async fn get_pins(&self) -> Result<PinSnapshot, ApiError> {
        let landing = self.landing_request(Method::GET, "/landing3").query(&[(
            "blocks",
            "personalplaylists,mixes,promotions,playlists,pins,pinned",
        )]);
        let (pins, landing, dashboard, stations) = tokio::join!(
            self.send_raw_value(self.landing_request(Method::GET, "/pins")),
            self.send_raw_value(landing),
            self.send_raw_value(self.landing_request(Method::GET, "/rotor/stations/dashboard")),
            self.send_raw_value(self.landing_request(Method::GET, "/rotor/stations/list")),
        );
        let pin_list = pins.as_ref().ok().and_then(|value| {
            value
                .as_array()
                .or_else(|| value["pins"].as_array())
                .or_else(|| value["pinned"].as_array())
        });
        if pin_list.is_none() && landing.is_err() && dashboard.is_err() && stations.is_err() {
            return Err(pins.err().unwrap_or_else(|| {
                ApiError::ServerMessage("Яндекс Музыка не вернула список закреплений".into())
            }));
        }
        Ok(parse_snapshot(
            pin_list,
            [landing.ok(), dashboard.ok(), stations.ok()]
                .iter()
                .flatten(),
        ))
    }

    pub async fn set_pin(
        &self,
        id: Option<u64>,
        playlist_owner: Option<u64>,
        seeds: Option<Vec<String>>,
        pinned: bool,
    ) -> Result<(), ApiError> {
        let (path, body) = match (id, playlist_owner, seeds) {
            (None, None, Some(seeds)) if valid_wave_seeds(&seeds) => {
                ("/pin/wave", json!({ "seeds": seeds.join(",") }))
            }
            (Some(id), Some(uid), None) => ("/pin/playlist", json!({ "uid": uid, "kind": id })),
            (Some(id), None, None) => ("/pin/album", json!({ "id": id })),
            _ => return Err(ApiError::ServerMessage("Некорректное закрепление".into())),
        };
        let method = if pinned { Method::PUT } else { Method::DELETE };
        let result = self
            .send_raw_value(self.landing_request(method, path).json(&body))
            .await?;
        if result == "ok" || (pinned && result["type"].is_string() && result["data"].is_object()) {
            Ok(())
        } else {
            Err(ApiError::ServerMessage(
                "Яндекс Музыка не подтвердила изменение закрепления".into(),
            ))
        }
    }
}

pub(super) fn valid_wave_seeds(seeds: &[String]) -> bool {
    !seeds.is_empty()
        && seeds.len() <= 32
        && seeds.iter().all(|seed| {
            !seed.is_empty()
                && seed.len() < 512
                && !seed.chars().any(|c| c.is_control() || c == ',')
        })
}

impl SidebarPin {
    fn key(&self) -> (&'static str, Option<u64>, String) {
        (self.kind, self.owner_uid, self.id.clone())
    }

    fn fill_metadata(&mut self, other: &Self) {
        self.title = self.title.take().or_else(|| other.title.clone());
        self.cover_uri = self.cover_uri.take().or_else(|| other.cover_uri.clone());
        self.subtitle = self.subtitle.take().or_else(|| other.subtitle.clone());
        self.filters = self.filters.take().or_else(|| other.filters.clone());
        if self.colors.is_empty() {
            self.colors.clone_from(&other.colors);
        }
    }
}

fn parse_snapshot<'a>(
    account: Option<&Vec<Value>>,
    sources: impl Iterator<Item = &'a Value>,
) -> PinSnapshot {
    let mut metadata = HashMap::new();
    let mut explicit = Vec::new();
    let mut flagged = Vec::new();
    for source in sources {
        collect_items(source, false, &mut |item, pinned| {
            match pinned {
                Some(true) => explicit.push(item.clone()),
                Some(false) => flagged.push(item.clone()),
                None => {}
            }
            metadata
                .entry(item.key())
                .and_modify(|previous: &mut SidebarPin| previous.fill_metadata(&item))
                .or_insert(item);
        });
    }
    let mut seen = HashSet::new();
    let mut enrich = |mut item: SidebarPin| {
        let key = item.key();
        if !seen.insert(key.clone()) {
            return None;
        }
        if let Some(other) = metadata.get(&key) {
            item.fill_metadata(other);
        }
        Some(item)
    };
    let pins = account.map(|list| {
        list.iter()
            .filter_map(parse_item)
            .filter_map(&mut enrich)
            .collect()
    });
    let supplemental = explicit
        .into_iter()
        .chain(flagged)
        .filter_map(enrich)
        .collect();
    PinSnapshot { pins, supplemental }
}

fn collect_items(value: &Value, pinned: bool, emit: &mut impl FnMut(SidebarPin, Option<bool>)) {
    if let Some(values) = value.as_array() {
        for entry in values {
            collect_items(entry, pinned, emit);
        }
        return;
    }
    let data = item_data(value);
    let item = parse_item(value);
    let is_card = item.is_some();
    if let Some(item) = item {
        let flag = pin_flag(value).or_else(|| pin_flag(data)) == Some(true);
        emit(
            item,
            if pinned {
                Some(true)
            } else {
                flag.then_some(false)
            },
        );
    }
    let block_pinned = pinned
        || matches!(
            value["type"].as_str(),
            Some("pins" | "pinned" | "pinned-items" | "pinned-stations")
        );
    for field in [
        "blocks", "entities", "items", "stations", "waves", "sections", "results",
    ] {
        if let Some(children) = value.get(field) {
            collect_items(children, block_pinned, emit);
        }
    }
    for field in [
        "pins",
        "pinned",
        "pinnedItems",
        "pinnedStations",
        "pinnedWaves",
    ] {
        if let Some(children) = value
            .get(field)
            .filter(|child| child.is_array() || child.is_object())
        {
            collect_items(children, true, emit);
        }
    }
    if let Some(payload) = value
        .get("data")
        .or_else(|| value.get("payload"))
        .filter(|child| child.is_object() || child.is_array())
    {
        // Некоторые блоки кладут список станций в data, карточки выше уже разобраны.
        if !is_card {
            collect_items(payload, block_pinned, emit);
        }
    }
}

fn item_data(value: &Value) -> &Value {
    let data = value
        .get("data")
        .or_else(|| value.get("payload"))
        .unwrap_or(value);
    ["station", "rotor", "wave", "album", "playlist"]
        .iter()
        .find_map(|field| data.get(field).filter(|item| item.is_object()))
        .unwrap_or(data)
}

fn parse_item(value: &Value) -> Option<SidebarPin> {
    let wrapper = value
        .get("data")
        .or_else(|| value.get("payload"))
        .unwrap_or(value);
    let data = item_data(value);
    let ty = value["type"].as_str().or_else(|| wrapper["type"].as_str());
    let seeds = [data, wrapper, value]
        .into_iter()
        .find_map(|item| {
            [
                "seeds",
                "waveSeeds",
                "originalSeeds",
                "seed",
                "stationId",
                "station_id",
                "waveId",
            ]
            .iter()
            .find_map(|field| item.get(field).and_then(parse_seeds))
        })
        .or_else(|| {
            let is_station = matches!(
                ty,
                Some(
                    "wave_item"
                        | "wave"
                        | "rotor"
                        | "station"
                        | "station_item"
                        | "rotor_item"
                        | "wave-item"
                )
            ) || ["station", "wave", "rotor"]
                .iter()
                .any(|field| wrapper.get(field).is_some());
            is_station.then(|| parse_seeds(&data["id"])).flatten()
        })
        .or_else(|| {
            value
                .as_str()
                .filter(|seed| seed.contains(':'))
                .and_then(|_| parse_seeds(value))
        });
    let (kind, id, owner_uid, seeds) = if let Some(seeds) = seeds {
        ("wave", seeds.join(","), None, seeds)
    } else if matches!(ty, Some("playlist" | "playlist_item"))
        || wrapper.get("playlist").is_some()
        || data["kind"].is_number()
    {
        let id = extract_json_id(&data["kind"])?;
        let owner = extract_json_id(&data["uid"])
            .or_else(|| extract_json_id(&data["owner"]["uid"]))?
            .parse()
            .ok()?;
        ("playlist", id, Some(owner), Vec::new())
    } else if matches!(ty, Some("album" | "album_item")) || wrapper.get("album").is_some() {
        (
            "album",
            extract_json_id(&data["id"]).or_else(|| extract_json_id(&data["albumId"]))?,
            None,
            Vec::new(),
        )
    } else {
        return None;
    };
    let text = |keys: &[&str]| {
        [data, wrapper, value].into_iter().find_map(|node| {
            keys.iter().find_map(|key| {
                node[*key]
                    .as_str()
                    .filter(|s| !s.trim().is_empty())
                    .map(str::to_owned)
            })
        })
    };
    let cover_uri = text(&[
        "coverUri",
        "fullImageUrl",
        "ogImage",
        "imageUrl",
        "imageUri",
    ])
    .or_else(|| {
        [data, wrapper].into_iter().find_map(|node| {
            let cover = &node["cover"];
            cover
                .as_str()
                .or_else(|| cover["uri"].as_str())
                .or_else(|| cover["url"].as_str())
                .or_else(|| cover["itemsUri"][0].as_str())
                .map(str::to_owned)
        })
    })
    .or_else(|| text(&["iconUrl", "iconImageUrl", "simpleWaveForegroundImageUrl"]))
    .or_else(|| {
        [data, wrapper].into_iter().find_map(|node| {
            let icon = &node["icon"];
            icon.as_str()
                .or_else(|| icon["imageUrl"].as_str())
                .or_else(|| icon["uri"].as_str())
                .or_else(|| icon["url"].as_str())
                .map(str::to_owned)
        })
    });
    let colors = [data, wrapper, value]
        .into_iter()
        .find_map(|node| {
            [
                "colors",
                "palette",
                "backgroundColor",
                "backgroundColors",
                "color",
                "waveColors",
                "derivedColors",
            ]
            .into_iter()
            .chain(["cover", "icon"])
            .find_map(|key| {
                let colors = parse_colors(&node[key]);
                (!colors.is_empty()).then_some(colors)
            })
        })
        .unwrap_or_default();
    let filters = [data, wrapper].into_iter().find_map(|node| {
        ["filters", "settings", "settings2", "settings3"]
            .into_iter()
            .find_map(|key| {
                let filter = &node[key];
                ["moodEnergy", "diversity", "language", "activity"]
                    .iter()
                    .any(|field| filter.get(field).is_some())
                    .then(|| serde_json::from_value::<WaveFilters>(filter.clone()).ok())
                    .flatten()
            })
    });
    Some(SidebarPin {
        kind,
        id,
        owner_uid,
        seeds,
        filters,
        colors,
        cover_uri,
        title: text(&["title", "name", "displayName"]),
        subtitle: text(&["subtitle", "subTitle", "description"]),
    })
}

fn parse_seeds(value: &Value) -> Option<Vec<String>> {
    let seed_id = |value: &Value| {
        let kind = value["type"].as_str()?;
        let tag = extract_json_id(value.get("tag").or_else(|| value.get("id"))?)?;
        Some(format!("{kind}:{tag}"))
    };
    let seeds = if let Some(text) = value.as_str() {
        text.split(',')
            .map(str::trim)
            .filter(|seed| !seed.is_empty())
            .map(str::to_owned)
            .collect()
    } else if let Some(values) = value.as_array() {
        values
            .iter()
            .flat_map(|entry| parse_seeds(entry).unwrap_or_default())
            .collect()
    } else {
        vec![seed_id(value)?]
    };
    valid_wave_seeds(&seeds).then_some(seeds)
}

fn parse_colors(value: &Value) -> Vec<String> {
    match value {
        Value::Array(values) => values.iter().flat_map(parse_colors).take(4).collect(),
        Value::Object(_) => [
            "primary",
            "secondary",
            "start",
            "end",
            "backgroundColor",
            "background",
            "accent",
            "average",
            "color",
            "colors",
        ]
        .iter()
        .flat_map(|key| parse_colors(&value[*key]))
        .take(4)
        .collect(),
        Value::String(value) => {
            let value = value.strip_prefix('#').unwrap_or(value);
            if [3, 6].contains(&value.len()) && value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                vec![format!("#{value}")]
            } else {
                Vec::new()
            }
        }
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn uses_account_seeds_for_mutations_playback_and_refill() {
        use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));
        let server = tokio::spawn(async move {
            let expected = [
                (
                    "PUT /pin/wave",
                    json!({"seeds": "user:likes,activity:holiday"}),
                    json!({"type": "wave_item", "data": {}}),
                ),
                (
                    "DELETE /pin/wave",
                    json!({"seeds": "user:likes,activity:holiday"}),
                    json!("ok"),
                ),
                (
                    "POST /rotor/session/new",
                    json!({"seeds": ["user:likes", "activity:holiday"], "includeTracksInResponse": true}),
                    json!({"radioSessionId": "station-session", "batchId": "first", "sequence": [{"track": {"id": 42}}]}),
                ),
                (
                    "POST /rotor/session/station-session/tracks",
                    json!({"queue": ["42"]}),
                    json!({"batchId": "next", "sequence": [{"track": {"id": 43}}]}),
                ),
            ];
            for (method, body, result) in expected {
                let mut socket = BufReader::new(listener.accept().await.unwrap().0);
                let mut request_line = String::new();
                socket.read_line(&mut request_line).await.unwrap();
                assert!(request_line.starts_with(method), "{request_line}");
                let mut size = 0;
                loop {
                    let mut line = String::new();
                    if socket.read_line(&mut line).await.unwrap() == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        size = value.trim().parse().unwrap();
                    }
                }
                let mut request_body = vec![0; size];
                socket.read_exact(&mut request_body).await.unwrap();
                assert_eq!(
                    serde_json::from_slice::<Value>(&request_body).unwrap(),
                    body
                );
                let response = json!({"result": result}).to_string();
                socket.write_all(format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}",
                    response.len()
                ).as_bytes()).await.unwrap();
            }
        });

        let station = crate::api::models::WaveStation {
            seeds: vec!["user:likes".into(), "activity:holiday".into()],
            filters: None,
        };
        client
            .set_pin(None, None, Some(station.seeds.clone()), true)
            .await
            .unwrap();
        client
            .set_pin(None, None, Some(station.seeds.clone()), false)
            .await
            .unwrap();
        let started = client
            .get_pinned_wave_tracks(&station, None, None, &[])
            .await
            .unwrap();
        assert_eq!(started.radio_session_id.as_deref(), Some("station-session"));
        let next = client
            .get_pinned_wave_tracks(
                &station,
                started.radio_session_id.as_deref(),
                Some("42:1"),
                &["42".into()],
            )
            .await
            .unwrap();
        assert_eq!(next.sequence[0].track.as_ref().unwrap().id, "43");
        server.await.unwrap();
    }

    #[test]
    fn keeps_interleaved_account_order_and_uses_rotor_and_landing_metadata() {
        let account = json!([
            {"type": "playlist_item", "data": {"uid": 7, "kind": 9}},
            {"type": "wave_item", "data": {"seeds": "user:onyourwave,activity:holiday"}},
            {"type": "album_item", "data": {"id": 42}},
        ]);
        let landing = json!({"blocks": [
            {"type": "pins", "entities": [{"type": "album", "data": {"id": 43, "title": "Pinned album"}}]},
            {"type": "mixes", "entities": [{"type": "rotor", "data": {"seeds": ["artist:15"], "name": "Artist"}, "isPinned": true}]}
        ]});
        let dashboard = json!({"stations": [{
            "station": {"seeds": ["user:onyourwave", "activity:holiday"], "name": "Мандаринка",
                "subtitle": "Моя волна по настроению", "colors": ["ff9900", "#6633dd"], "fullImageUrl": "avatars.yandex.net/example/%%"}
        }, {"station": {"id": {"type": "user", "tag": "likes"}, "name": "Мне нравится"}, "pinned": true}]});
        let snapshot = parse_snapshot(account.as_array(), [&landing, &dashboard].into_iter());
        let pins = snapshot.pins.unwrap();
        assert_eq!(
            pins.iter().map(|item| item.kind).collect::<Vec<_>>(),
            ["playlist", "wave", "album"]
        );
        assert_eq!(pins[1].title.as_deref(), Some("Мандаринка"));
        assert_eq!(
            pins[1].cover_uri.as_deref(),
            Some("avatars.yandex.net/example/%%")
        );
        assert_eq!(pins[1].colors, ["#ff9900", "#6633dd"]);
        assert_eq!(
            snapshot
                .supplemental
                .iter()
                .map(|item| item.id.as_str())
                .collect::<Vec<_>>(),
            ["43", "artist:15", "user:likes"]
        );
    }
}
