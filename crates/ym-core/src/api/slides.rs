use std::collections::HashSet;

use chrono::{Datelike, Utc};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::{debug, warn};

use super::{Playlist, Track, YandexMusicClient};
use crate::error::ApiError;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapPlaylistRef {
    pub owner_uid: Option<u64>,
    pub owner_name: Option<String>,
    pub kind: Option<u64>,
    pub uuid: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapAudioPreview {
    pub artist_id: Option<String>,
    pub track_id: Option<String>,
    pub query: Option<String>,
    pub title: Option<String>,
    pub artist: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapStat {
    pub value: Option<String>,
    pub suffix: Option<String>,
    pub description: Option<String>,
    pub footer: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapListItem {
    pub position: Option<u64>,
    pub title: String,
    pub subtitle: Option<String>,
    pub value: Option<String>,
    pub cover_url: Option<String>,
    pub cover_circle: bool,
    pub artist_id: Option<String>,
    pub track_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapAction {
    pub kind: String,
    pub label: Option<String>,
    pub owner_uid: Option<u64>,
    pub owner_name: Option<String>,
    pub playlist_kind: Option<u64>,
    pub playlist_uuid: Option<String>,
    pub entity_type: Option<String>,
    pub entity_id: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapSlide {
    pub id: String,
    pub kind: String,
    pub content_type: String,
    pub color: Option<String>,
    pub bg_image_url: Option<String>,
    pub kicker: Option<String>,
    pub headline: Option<String>,
    pub headline_suffix: Option<String>,
    pub is_numeric_headline: bool,
    pub subtitle: Option<String>,
    pub detail: Option<String>,
    pub badge: Option<String>,
    pub cover_url: Option<String>,
    pub cover_circle: bool,
    pub extra_covers: Vec<String>,
    pub stats: Vec<RecapStat>,
    pub items: Vec<RecapListItem>,
    pub is_ordered: bool,
    pub preview: Option<RecapAudioPreview>,
    pub action: Option<RecapAction>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct RecapSummary {
    pub title: String,
    pub minutes: Option<u64>,
    pub minutes_label: Option<String>,
    pub percentile_text: Option<String>,
    pub top_artist: Option<String>,
    pub top_track: Option<String>,
    pub top_track_artist: Option<String>,
    pub top_tracks: Vec<String>,
    pub genres: Vec<String>,
    pub facts: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct YearRecap {
    pub title: String,
    pub logo_url: Option<String>,
    pub source: String,
    pub slides: Vec<RecapSlide>,
    pub playlist: Option<RecapPlaylistRef>,
    pub summary: RecapSummary,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ParsedMusicLink {
    Playlist {
        owner_uid: Option<u64>,
        owner_name: Option<String>,
        kind: u64,
    },
    PlaylistUuid(String),
    Artist(String),
    Track(String),
    Album(String),
    SlidesSpecial(String),
    UserSlides,
}

impl YandexMusicClient {
    /// Загружает реальные итоги года («Распаковку») текущего аккаунта.
    pub async fn get_year_recap(
        &self,
        campaign_hint: Option<&str>,
    ) -> Result<YearRecap, ApiError> {
        let year = Utc::now().year();
        let default_title = format!("Распаковка {year}");

        match self.fetch_recap_path("/recap-slides/user").await {
            Ok(Some(raw)) => {
                let recap = parse_recap_slides(&raw, "user", &default_title);
                if !recap.slides.is_empty() {
                    return Ok(recap);
                }
            }
            Ok(None) => {}
            Err(err @ (ApiError::Unauthorized | ApiError::HttpChain(_))) => return Err(err),
            Err(err) => warn!("Не удалось загрузить /recap-slides/user: {err}"),
        }

        let mut candidates = Vec::new();
        if let Some(hint) = campaign_hint.filter(|id| is_safe_segment(id)) {
            candidates.push(hint.to_owned());
        }
        let current_campaign = format!("unboxing{year}");
        if !candidates.contains(&current_campaign) {
            candidates.push(current_campaign);
        }
        let prev_campaign = format!("unboxing{}", year - 1);
        if !candidates.contains(&prev_campaign) {
            candidates.push(prev_campaign);
        }

        for campaign in candidates {
            let path = format!("/recap-slides/special/{campaign}");
            match self.fetch_recap_path(&path).await {
                Ok(Some(raw)) => {
                    let source = format!("special:{campaign}");
                    let recap = parse_recap_slides(&raw, &source, &default_title);
                    if !recap.slides.is_empty() {
                        return Ok(recap);
                    }
                }
                Ok(None) => {}
                Err(err @ (ApiError::Unauthorized | ApiError::HttpChain(_))) => return Err(err),
                Err(err) => debug!("Пропуск {path}: {err}"),
            }
        }

        Ok(YearRecap {
            title: default_title.clone(),
            summary: RecapSummary {
                title: default_title,
                ..RecapSummary::default()
            },
            ..YearRecap::default()
        })
    }

    async fn fetch_recap_path(&self, path: &str) -> Result<Option<Value>, ApiError> {
        match self
            .send_raw_value(self.landing_request(Method::GET, path))
            .await
        {
            Ok(value) => Ok(Some(value)),
            Err(ApiError::UnexpectedStatus { status, .. })
                if matches!(status, 400 | 404 | 410 | 451) =>
            {
                Ok(None)
            }
            Err(err) => Err(err),
        }
    }

    /// Загружает треки плейлиста по UID/логину+kind или UUID для запуска из «Распаковки».
    pub async fn get_recap_playlist_tracks(
        &self,
        owner: Option<u64>,
        owner_name: Option<&str>,
        kind: Option<u64>,
        uuid: Option<&str>,
    ) -> Result<Vec<Track>, ApiError> {
        let playlist = if let Some(uuid) = uuid.map(str::trim).filter(|s| is_safe_segment(s)) {
            let path = format!("/playlist/{uuid}");
            let value = self
                .send_raw_value(self.landing_request(Method::GET, &path))
                .await?;
            serde_json::from_value::<Playlist>(value.get("playlist").unwrap_or(&value).clone())
                .map_err(|error| ApiError::Json(error.to_string()))?
        } else if let (Some(name), Some(kind)) = (
            owner_name.map(str::trim).filter(|s| is_safe_segment(s)),
            kind,
        ) {
            let path = format!("/users/{name}/playlists/{kind}");
            let value = self
                .send_raw_value(
                    self.landing_request(Method::GET, &path)
                        .query(&[("richTracks", "true")]),
                )
                .await?;
            serde_json::from_value::<Playlist>(value.get("playlist").unwrap_or(&value).clone())
                .map_err(|error| ApiError::Json(error.to_string()))?
        } else if let (Some(owner), Some(kind)) = (owner, kind) {
            self.get_playlist(owner, kind).await?
        } else {
            return Err(ApiError::ServerMessage(
                "Не указан идентификатор плейлиста итогов года".into(),
            ));
        };

        let mut tracks: Vec<_> = playlist
            .tracks
            .iter()
            .filter_map(|entry| entry.track.clone())
            .collect();
        if tracks.is_empty() {
            let ids: Vec<_> = playlist
                .tracks
                .into_iter()
                .map(|entry| entry.id)
                .filter(|id| !id.is_empty())
                .collect();
            if !ids.is_empty() {
                tracks = self.get_tracks_meta(&ids).await?;
            }
        }
        Ok(tracks)
    }
}

pub(crate) fn is_safe_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment != "."
        && segment != ".."
        && segment
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

pub(crate) fn parse_music_link(raw_url: &str) -> Option<ParsedMusicLink> {
    let trimmed = raw_url.trim();
    let path = trimmed
        .strip_prefix("https://music.yandex.ru/")
        .or_else(|| trimmed.strip_prefix("https://music.yandex.com/"))
        .or_else(|| trimmed.strip_prefix("http://music.yandex.ru/"))
        .or_else(|| trimmed.strip_prefix("yandexmusic://"))
        .or_else(|| trimmed.strip_prefix('/'))?;
    let path = path.split(['?', '#']).next()?.trim_matches('/');
    let parts: Vec<_> = path.split('/').collect();
    match parts.as_slice() {
        ["users", owner, "playlists", kind] => {
            let kind = kind.parse().ok()?;
            if let Ok(uid) = owner.parse() {
                Some(ParsedMusicLink::Playlist {
                    owner_uid: Some(uid),
                    owner_name: None,
                    kind,
                })
            } else if is_safe_segment(owner) {
                Some(ParsedMusicLink::Playlist {
                    owner_uid: None,
                    owner_name: Some((*owner).into()),
                    kind,
                })
            } else {
                None
            }
        }
        ["playlists" | "playlist", id] if is_safe_segment(id) => {
            Some(ParsedMusicLink::PlaylistUuid((*id).into()))
        }
        ["artist", id, ..] => Some(ParsedMusicLink::Artist(digits_id(id)?)),
        ["album", _, "track", id, ..] => Some(ParsedMusicLink::Track(digits_id(id)?)),
        ["track", id, ..] => Some(ParsedMusicLink::Track(digits_id(id)?)),
        ["album", id, ..] => Some(ParsedMusicLink::Album(digits_id(id)?)),
        ["slides", "special", campaign] if is_safe_segment(campaign) => {
            Some(ParsedMusicLink::SlidesSpecial((*campaign).into()))
        }
        ["slides", "user"] => Some(ParsedMusicLink::UserSlides),
        _ => None,
    }
}

pub fn parse_recap_slides(raw: &Value, source: &str, default_title: &str) -> YearRecap {
    let slide_values = raw
        .get("slides")
        .and_then(Value::as_array)
        .or_else(|| raw.as_array())
        .map(Vec::as_slice)
        .unwrap_or_default();

    let logo_url = raw
        .get("logo")
        .and_then(Value::as_str)
        .and_then(|uri| normalize_media_url(uri, Some(400)));

    let mut slides = Vec::new();
    let mut playlist = None;

    for (index, raw_slide) in slide_values.iter().enumerate() {
        if let Some(parsed) = parse_single_slide(raw_slide, index) {
            if playlist.is_none()
                && let Some(action) = &parsed.action
                && action.kind == "playlist"
            {
                playlist = Some(RecapPlaylistRef {
                    owner_uid: action.owner_uid,
                    owner_name: action.owner_name.clone(),
                    kind: action.playlist_kind,
                    uuid: action.playlist_uuid.clone(),
                    title: parsed.headline.clone().or_else(|| action.label.clone()),
                });
            }
            slides.push(parsed);
        }
    }

    let summary = build_summary(default_title, &slides);
    let has_outro = slides
        .iter()
        .any(|slide| slide.action.as_ref().is_some_and(|a| a.kind == "share"));
    if !slides.is_empty() && !has_outro {
        slides.push(build_share_outro_slide(default_title, &summary));
    }

    YearRecap {
        title: default_title.to_owned(),
        logo_url,
        source: source.to_owned(),
        slides,
        playlist,
        summary,
    }
}

fn parse_single_slide(raw: &Value, index: usize) -> Option<RecapSlide> {
    let content = raw.get("content")?;
    let content_type = content["type"].as_str()?.trim().to_owned();
    if content_type == "PAY_CARD" {
        return None;
    }
    let data = content.get("data").unwrap_or(content);
    let action = parse_slide_button(&raw["button"]);
    let color = sanitize_color(raw["meta"]["color"].as_str());
    let bg_image_url = raw["background"]["bgImageUrl"]
        .as_str()
        .or_else(|| raw["background"]["lastFrameVideoUrl"].as_str())
        .or_else(|| raw["background"]["firstFrameVideoUrl"].as_str())
        .and_then(|url| normalize_media_url(url, Some(800)))
        .filter(|url| !url.ends_with(".mp4") && !url.ends_with(".webm"));

    let mut slide = RecapSlide {
        id: clean_text(&raw["id"]).unwrap_or_else(|| format!("slide-{}", index + 1)),
        kind: "generic".to_owned(),
        content_type: content_type.clone(),
        color,
        bg_image_url,
        action,
        ..RecapSlide::default()
    };

    let mut fallback_preview = None;

    match content_type.as_str() {
        "STATS" | "STATS_STORIES" => {
            slide.kind = "stats".to_owned();
            slide.kicker = clean_text(&data["header"]);
            let slide_footer = clean_text(&data["footer"]);
            let stats = collect_stats(&data["stats"]);
            if stats.is_empty() && slide.kicker.is_none() && slide_footer.is_none() {
                return None;
            }
            if let Some(primary) = stats.first() {
                slide.headline = primary.value.clone().or_else(|| primary.description.clone());
                slide.headline_suffix = primary.suffix.clone();
                slide.is_numeric_headline = primary.value.is_some();
                slide.subtitle = if primary.value.is_some() {
                    primary.description.clone()
                } else {
                    None
                };
                slide.badge = primary.footer.clone().or(slide_footer.clone());
            }
            slide.stats = stats.into_iter().skip(1).collect();
            if slide.badge.is_none()
                && let Some(pos) = slide.stats.iter().position(|stat| {
                    stat.footer.as_deref().is_some_and(is_percentile_text)
                        || stat.description.as_deref().is_some_and(is_percentile_text)
                })
            {
                let item = slide.stats.remove(pos);
                slide.badge = item.footer.or(item.description);
            } else if slide.detail.is_none()
                && slide_footer.as_deref() != slide.badge.as_deref()
            {
                slide.detail = slide_footer;
            }
        }
        "TEXT_FACT" => {
            slide.kind = "stats".to_owned();
            slide.kicker = clean_text(&data["coverTitle"]);
            let (value_text, _) = format_stat_value(&data["value"]);
            slide.headline = value_text.clone().or_else(|| clean_text(&data["valueDescription"]));
            slide.headline_suffix = clean_text(&data["valueSuffix"]);
            slide.is_numeric_headline = value_text.is_some();
            slide.subtitle = if value_text.is_some() {
                clean_text(&data["valueDescription"])
            } else {
                None
            };
            slide.badge = clean_text(&data["footer"]);
            slide.cover_url = clean_text(&data["smallCover"])
                .and_then(|uri| normalize_media_url(&uri, Some(400)));
            slide.cover_circle = data["coverType"].as_str() == Some("CIRCLE");
        }
        "ARTISTS" => {
            slide.kind = "artists".to_owned();
            let (value_text, _) = format_stat_value(&data["value"]);
            slide.headline = value_text.clone().or_else(|| clean_text(&data["valueDescription"]));
            slide.headline_suffix = clean_text(&data["valueSuffix"]);
            slide.is_numeric_headline = value_text.is_some();
            slide.subtitle = if value_text.is_some() {
                clean_text(&data["valueDescription"])
            } else {
                None
            };
            slide.badge = clean_text(&data["footer"]);
            slide.extra_covers = data["covers"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|c| extract_cover_url(c, 300))
                        .take(5)
                        .collect()
                })
                .unwrap_or_default();
        }
        "SINGLE_ENTITY" | "FULLSCREEN_ENTITY_STORIES" => {
            slide.kicker = clean_text(&data["description"]);
            slide.headline = clean_text(&data["title"]);
            slide.subtitle = clean_text(&data["subtitle"]);
            slide.cover_url = extract_cover_url(&data["cover"], 600);
            if let Some(small) = extract_cover_url(&data["smallRoundCover"], 200) {
                slide.extra_covers.push(small);
            }
            let entity_type = data["entityType"].as_str().unwrap_or_default();
            slide.kind = classify_single_entity_kind(
                slide.kicker.as_deref(),
                slide.headline.as_deref(),
                entity_type,
                slide.action.as_ref(),
            );
            slide.cover_circle = slide.kind == "artist";
            fallback_preview = preview_from_entity_slide(
                &slide.kind,
                slide.headline.as_deref(),
                slide.subtitle.as_deref(),
                slide.action.as_ref(),
                data,
            );
        }
        "CHART" | "CHART_FAVORITES" | "CHART_ARTIST" => {
            slide.is_ordered = data["isOrderVisible"].as_bool().unwrap_or(content_type != "CHART_ARTIST");
            slide.kicker = clean_text(&data["description"])
                .or_else(|| (content_type == "CHART_ARTIST").then(|| "Главный артист года".into()));
            if content_type == "CHART_ARTIST" {
                slide.kind = "artist".to_owned();
                slide.headline = clean_text(&data["title"]);
                slide.cover_url = extract_cover_url(&data["cover"], 400);
                slide.cover_circle = true;
            } else if content_type == "CHART_FAVORITES" {
                let (value_text, _) = format_stat_value(&data["value"]);
                slide.headline = value_text.clone();
                slide.headline_suffix = clean_text(&data["valueSuffix"]);
                slide.is_numeric_headline = value_text.is_some();
                slide.subtitle = clean_text(&data["valueDescription"]);
                slide.badge = clean_text(&data["footer"]);
            }
            slide.items = parse_chart_items(&data["items"]);
            if slide.kind == "generic" {
                slide.kind = classify_chart_kind(slide.kicker.as_deref(), &slide.items);
            }
            if slide.headline.is_none()
                && let Some(first) = slide.items.first()
            {
                slide.headline = Some(first.title.clone());
                if slide.items.len() == 1 {
                    slide.subtitle = first.subtitle.clone();
                    slide.cover_url = first.cover_url.clone();
                    slide.cover_circle = first.cover_circle;
                }
            }
            fallback_preview = preview_from_chart_slide(
                &slide.kind,
                slide.headline.as_deref(),
                &slide.items,
                slide.action.as_ref(),
            );
        }
        "THEN_NOW_COMPARISON" => {
            slide.kind = "comparison".to_owned();
            slide.headline = clean_text(&data["title"]);
            slide.kicker = clean_text(&data["subtitle"]);
            for key in ["firstItem", "secondItem"] {
                let node = &data[key];
                if !node.is_object() {
                    continue;
                }
                let track = &node["track"];
                let track_title = clean_text(&track["title"]);
                let artists = join_artist_names(&track["artists"])
                    .or_else(|| clean_text(&track["artistsName"]));
                let label = clean_text(&node["label"]).or_else(|| clean_text(&node["description"]));
                let line = match (artists.as_deref(), track_title.as_deref()) {
                    (Some(a), Some(t)) => Some(format!("{a} — {t}")),
                    (None, Some(t)) => Some(t.to_owned()),
                    _ => clean_text(&node["description"]),
                };
                if let Some(title) = label.or(track_title.clone()) {
                    let item = RecapListItem {
                        position: None,
                        title,
                        subtitle: line,
                        value: None,
                        cover_url: extract_cover_url(&track["cover"], 200)
                            .or_else(|| clean_text(&track["coverUri"]).and_then(|u| normalize_media_url(&u, Some(200)))),
                        cover_circle: false,
                        artist_id: first_artist_id(&track["artists"]),
                        track_id: digits_id_from_value(&track["id"]),
                    };
                    slide.items.push(item);
                }
            }
            fallback_preview = preview_from_chart_slide(
                "track",
                None,
                &slide.items,
                slide.action.as_ref(),
            );
        }
        "CAROUSEL" => {
            slide.kind = "carousel".to_owned();
            if let Some(arr) = data["items"].as_array() {
                for (idx, entry) in arr.iter().take(6).enumerate() {
                    let d = entry.get("data").unwrap_or(entry);
                    if idx == 0 {
                        slide.headline = clean_text(&d["title"]);
                        slide.subtitle = clean_text(&d["subtitle"]);
                        slide.detail = clean_text(&d["description"]);
                        slide.cover_url = extract_cover_url(&d["cover"], 600);
                    }
                    if let Some(title) = clean_text(&d["title"]) {
                        slide.items.push(RecapListItem {
                            position: Some((idx + 1) as u64),
                            title,
                            subtitle: clean_text(&d["subtitle"]),
                            value: None,
                            cover_url: extract_cover_url(&d["cover"], 200),
                            cover_circle: false,
                            artist_id: None,
                            track_id: None,
                        });
                    }
                }
            }
        }
        "LINEUP" => {
            slide.kind = "lineup".to_owned();
            if let Some(first) = data["items"].as_array().and_then(|a| a.first()) {
                let d = first.get("data").unwrap_or(first);
                slide.kicker = clean_text(&d["metaLabel"]).or_else(|| clean_text(&d["eventTagLabel"]));
                slide.headline = clean_text(&d["festivalTitle"]);
                slide.detail = clean_text(&d["contentDescription"]);
                slide.cover_url = extract_cover_url(&d["contentImage"], 600)
                    .or_else(|| extract_cover_url(&d["contentBackground"], 800));
                if let Some(artists) = d["artists"].as_array() {
                    for (idx, artist) in artists.iter().take(6).enumerate() {
                        if let Some(name) = clean_text(artist) {
                            slide.items.push(RecapListItem {
                                position: Some((idx + 1) as u64),
                                title: name,
                                subtitle: None,
                                value: None,
                                cover_url: None,
                                cover_circle: true,
                                artist_id: None,
                                track_id: None,
                            });
                        }
                    }
                }
            }
        }
        "TEXT" | "TEXT_EXTENDED" => {
            slide.headline = clean_text(&data["title"]);
            slide.subtitle = clean_text(&data["subtitle"]);
            slide.detail = clean_text(&data["description"])
                .or_else(|| clean_text(&content["disclaimer"]["text"]));
            slide.kind = if slide.action.as_ref().is_some_and(|a| a.kind == "share") {
                "outro".to_owned()
            } else if index == 0 {
                "intro".to_owned()
            } else {
                "text".to_owned()
            };
        }
        _ => {
            slide.headline = clean_text(&data["title"]).or_else(|| clean_text(&data["header"]));
            slide.subtitle = clean_text(&data["subtitle"])
                .or_else(|| clean_text(&data["description"]))
                .or_else(|| clean_text(&data["text"]));
        }
    }

    let has_content = slide.headline.is_some()
        || slide.subtitle.is_some()
        || slide.detail.is_some()
        || slide.badge.is_some()
        || slide.cover_url.is_some()
        || !slide.stats.is_empty()
        || !slide.items.is_empty()
        || !slide.extra_covers.is_empty();
    if !has_content {
        return None;
    }

    slide.preview = extract_trailer_preview(&raw["trailer"])
        .or_else(|| preview_from_action(slide.action.as_ref()))
        .or(fallback_preview);

    Some(slide)
}

fn collect_stats(value: &Value) -> Vec<RecapStat> {
    value
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|entry| {
                    let (val_text, _) = format_stat_value(&entry["value"]);
                    let desc = clean_text(&entry["valueDescription"]);
                    let footer = clean_text(&entry["footer"]);
                    let suffix = clean_text(&entry["valueSuffix"]);
                    if val_text.is_none() && desc.is_none() && footer.is_none() {
                        return None;
                    }
                    Some(RecapStat {
                        value: val_text,
                        suffix,
                        description: desc,
                        footer,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_chart_items(value: &Value) -> Vec<RecapListItem> {
    value
        .as_array()
        .map(|arr| {
            arr.iter()
                .enumerate()
                .filter_map(|(idx, item)| {
                    let (numeric_val, _) = format_stat_value(&item["value"]);
                    let title = clean_text(&item["title"]).or(numeric_val.clone())?;
                    let subtitle = clean_text(&item["subtitle"]);
                    let cover_url = extract_cover_url(&item["cover"], 200);
                    let cover_circle = item["coverType"].as_str() == Some("CIRCLE");
                    let artist_id = digits_id_from_value(&item["artistId"])
                        .or_else(|| first_artist_id(&item["artists"]));
                    let track_id = digits_id_from_value(&item["trackId"])
                        .or_else(|| digits_id_from_value(&item["id"]));
                    Some(RecapListItem {
                        position: Some((idx + 1) as u64),
                        title,
                        subtitle,
                        value: numeric_val,
                        cover_url,
                        cover_circle,
                        artist_id,
                        track_id,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_slide_button(button: &Value) -> Option<RecapAction> {
    let kind_raw = button["type"].as_str()?;
    let data = &button["data"];
    match kind_raw {
        "SHARE" => Some(RecapAction {
            kind: "share".to_owned(),
            label: clean_text(&data["title"]).or_else(|| Some("Поделиться".to_owned())),
            ..RecapAction::default()
        }),
        "LIKE" => {
            let entity_id = digits_or_composite_id(&data["entityId"])?;
            let entity_type = data["entityType"].as_str().map(str::to_owned);
            let label = clean_text(&data["unliked"]["title"])
                .or_else(|| clean_text(&data["liked"]["title"]));
            Some(RecapAction {
                kind: "like".to_owned(),
                label,
                entity_type,
                entity_id: Some(entity_id),
                ..RecapAction::default()
            })
        }
        "ACTION" | "SIMPLE" => {
            let url = clean_text(&data["action"]["weblink"])
                .or_else(|| clean_text(&data["url"]))?;
            let label = clean_text(&data["title"]);
            match parse_music_link(&url) {
                Some(ParsedMusicLink::Playlist {
                    owner_uid,
                    owner_name,
                    kind,
                }) => Some(RecapAction {
                    kind: "playlist".to_owned(),
                    label: label.or_else(|| Some("Слушать плейлист".to_owned())),
                    owner_uid,
                    owner_name,
                    playlist_kind: Some(kind),
                    url: Some(url),
                    ..RecapAction::default()
                }),
                Some(ParsedMusicLink::PlaylistUuid(uuid)) => Some(RecapAction {
                    kind: "playlist".to_owned(),
                    label: label.or_else(|| Some("Слушать плейлист".to_owned())),
                    playlist_uuid: Some(uuid),
                    url: Some(url),
                    ..RecapAction::default()
                }),
                Some(ParsedMusicLink::Artist(id)) => Some(RecapAction {
                    kind: "artist".to_owned(),
                    label,
                    entity_type: Some("ARTIST".to_owned()),
                    entity_id: Some(id),
                    url: Some(url),
                    ..RecapAction::default()
                }),
                Some(ParsedMusicLink::Track(id)) => Some(RecapAction {
                    kind: "track".to_owned(),
                    label,
                    entity_type: Some("TRACK".to_owned()),
                    entity_id: Some(id),
                    url: Some(url),
                    ..RecapAction::default()
                }),
                Some(ParsedMusicLink::Album(id)) => Some(RecapAction {
                    kind: "album".to_owned(),
                    label,
                    entity_type: Some("ALBUM".to_owned()),
                    entity_id: Some(id),
                    url: Some(url),
                    ..RecapAction::default()
                }),
                _ => Some(RecapAction {
                    kind: "link".to_owned(),
                    label,
                    url: Some(url),
                    ..RecapAction::default()
                }),
            }
        }
        _ => None,
    }
}

fn extract_trailer_preview(trailer: &Value) -> Option<RecapAudioPreview> {
    let tracks = trailer["tracks"].as_array()?;
    let track = tracks
        .iter()
        .find(|entry| entry["available"].as_bool() != Some(false))?;
    let track_id = digits_id_from_value(&track["id"])?;
    let artist_id = first_artist_id(&track["artists"]);
    Some(RecapAudioPreview {
        artist_id,
        track_id: Some(track_id),
        query: None,
        title: clean_text(&track["title"]),
        artist: join_artist_names(&track["artists"]),
    })
}

fn preview_from_action(action: Option<&RecapAction>) -> Option<RecapAudioPreview> {
    let action = action?;
    match action.entity_type.as_deref() {
        Some("TRACK") => Some(RecapAudioPreview {
            track_id: digits_id(action.entity_id.as_deref()?),
            artist_id: None,
            query: None,
            title: None,
            artist: None,
        }),
        Some("ARTIST") => Some(RecapAudioPreview {
            artist_id: digits_id(action.entity_id.as_deref()?),
            track_id: None,
            query: None,
            title: None,
            artist: None,
        }),
        _ => None,
    }
}

fn preview_from_entity_slide(
    kind: &str,
    title: Option<&str>,
    subtitle: Option<&str>,
    action: Option<&RecapAction>,
    data: &Value,
) -> Option<RecapAudioPreview> {
    if let Some(prev) = preview_from_action(action) {
        return Some(prev);
    }
    let track_id = digits_id_from_value(&data["trackId"]);
    let artist_id = digits_id_from_value(&data["artistId"]);
    if track_id.is_some() || artist_id.is_some() {
        return Some(RecapAudioPreview {
            artist_id,
            track_id,
            query: None,
            title: title.map(str::to_owned),
            artist: subtitle.map(str::to_owned),
        });
    }
    match kind {
        "artist" => Some(RecapAudioPreview {
            artist_id: None,
            track_id: None,
            query: title.map(str::to_owned),
            title: None,
            artist: title.map(str::to_owned),
        }),
        "track" => {
            let title = title?;
            let q = match subtitle {
                Some(sub) => format!("{sub} {title}"),
                None => title.to_owned(),
            };
            Some(RecapAudioPreview {
                artist_id: None,
                track_id: None,
                query: Some(q),
                title: Some(title.to_owned()),
                artist: subtitle.map(str::to_owned),
            })
        }
        _ => None,
    }
}

fn preview_from_chart_slide(
    kind: &str,
    headline: Option<&str>,
    items: &[RecapListItem],
    action: Option<&RecapAction>,
) -> Option<RecapAudioPreview> {
    if let Some(prev) = preview_from_action(action) {
        return Some(prev);
    }
    if matches!(kind, "genres") {
        return None;
    }
    if kind == "artist"
        && let Some(name) = headline
    {
        return Some(RecapAudioPreview {
            artist_id: items.iter().find_map(|item| item.artist_id.clone()),
            track_id: items.iter().find_map(|item| item.track_id.clone()),
            query: Some(name.to_owned()),
            title: items.first().map(|item| item.title.clone()),
            artist: Some(name.to_owned()),
        });
    }
    let first = items.first()?;
    if first.track_id.is_some() || first.artist_id.is_some() {
        return Some(RecapAudioPreview {
            artist_id: first.artist_id.clone(),
            track_id: first.track_id.clone(),
            query: None,
            title: Some(first.title.clone()),
            artist: first.subtitle.clone(),
        });
    }
    if matches!(kind, "tracks" | "track" | "artists") {
        let q = match &first.subtitle {
            Some(sub) if !is_pure_count_text(sub) => format!("{sub} {}", first.title),
            _ => first.title.clone(),
        };
        return Some(RecapAudioPreview {
            artist_id: None,
            track_id: None,
            query: Some(q),
            title: Some(first.title.clone()),
            artist: first.subtitle.clone(),
        });
    }
    None
}

fn classify_single_entity_kind(
    kicker: Option<&str>,
    headline: Option<&str>,
    entity_type: &str,
    action: Option<&RecapAction>,
) -> String {
    if action.is_some_and(|a| a.kind == "playlist")
        || matches!(headline, Some(t) if is_year_playlist_title(t))
        || matches!(kicker, Some(k) if k.to_lowercase().contains("плейлист"))
    {
        return "playlist".to_owned();
    }
    if action.is_some_and(|a| a.entity_type.as_deref() == Some("ARTIST"))
        || matches!(kicker, Some(k) if contains_artist_word(k))
    {
        return "artist".to_owned();
    }
    if entity_type == "TRACK"
        || action.is_some_and(|a| a.entity_type.as_deref() == Some("TRACK"))
        || matches!(kicker, Some(k) if contains_track_word(k))
    {
        return "track".to_owned();
    }
    if entity_type == "REWIND" {
        return "playlist".to_owned();
    }
    "entity".to_owned()
}

fn classify_chart_kind(kicker: Option<&str>, items: &[RecapListItem]) -> String {
    let lower = kicker.unwrap_or_default().to_lowercase();
    if lower.contains("жанр") {
        return "genres".to_owned();
    }
    if lower.contains("артист") || lower.contains("исполнител") {
        return "artists".to_owned();
    }
    if lower.contains("трек") || lower.contains("песн") {
        return "tracks".to_owned();
    }
    if !items.is_empty() && items.iter().all(|item| item.cover_circle) {
        return "artists".to_owned();
    }
    if items.iter().any(|item| item.subtitle.is_some() && !item.cover_circle) {
        return "tracks".to_owned();
    }
    "chart".to_owned()
}

fn build_summary(title: &str, slides: &[RecapSlide]) -> RecapSummary {
    let mut summary = RecapSummary {
        title: title.to_owned(),
        ..RecapSummary::default()
    };
    let mut seen_facts = HashSet::new();

    for slide in slides {
        if slide.is_numeric_headline
            && let Some(val_str) = slide.headline.as_deref()
        {
            let desc = slide.subtitle.as_deref().unwrap_or_default();
            let desc_lower = desc.to_lowercase();
            let numeric = parse_u64_digits(val_str);
            if (desc_lower.contains("минут") || slide.headline_suffix.as_deref() == Some("мин"))
                && summary.minutes.is_none()
            {
                summary.minutes = numeric;
                let suffix = slide.headline_suffix.as_deref().unwrap_or("");
                let combined = format!(
                    "{val_str}{} {desc}",
                    if suffix.is_empty() {
                        "".to_owned()
                    } else {
                        format!(" {suffix}")
                    }
                )
                .trim()
                .to_owned();
                summary.minutes_label = Some(combined.clone());
                if seen_facts.insert(combined.clone()) {
                    summary.facts.push(combined);
                }
            } else if !desc.is_empty() {
                let fact = format!("{val_str} {desc}");
                if seen_facts.insert(fact.clone()) {
                    summary.facts.push(fact);
                }
            }
        }
        if let Some(badge) = slide.badge.as_deref() {
            if is_percentile_text(badge) && summary.percentile_text.is_none() {
                summary.percentile_text = Some(badge.to_owned());
            } else if seen_facts.insert(badge.to_owned()) {
                summary.facts.push(badge.to_owned());
            }
        }
        if slide.kind == "artist" && summary.top_artist.is_none() {
            summary.top_artist = slide.headline.clone();
        }
        if slide.kind == "artists"
            && summary.top_artist.is_none()
            && let Some(first) = slide.items.first()
        {
            summary.top_artist = Some(first.title.clone());
        }
        if slide.kind == "track" && summary.top_track.is_none() {
            summary.top_track = slide.headline.clone();
            summary.top_track_artist = slide.subtitle.clone();
        }
        if slide.kind == "tracks" {
            for item in slide.items.iter().take(5) {
                let formatted = match item.subtitle.as_deref() {
                    Some(sub) => format!("{} — {sub}", item.title),
                    None => item.title.clone(),
                };
                if summary.top_tracks.len() < 5 && !summary.top_tracks.contains(&formatted) {
                    summary.top_tracks.push(formatted);
                }
            }
            if summary.top_track.is_none()
                && let Some(first) = slide.items.first()
            {
                summary.top_track = Some(first.title.clone());
                summary.top_track_artist = first.subtitle.clone();
            }
        }
        if slide.kind == "genres" {
            for item in slide.items.iter().take(5) {
                if !summary.genres.contains(&item.title) {
                    summary.genres.push(item.title.clone());
                }
            }
        }
    }

    summary
}

fn build_share_outro_slide(title: &str, summary: &RecapSummary) -> RecapSlide {
    let mut detail_parts = Vec::new();
    if let Some(min) = summary.minutes_label.as_deref() {
        detail_parts.push(min.to_owned());
    }
    if let Some(artist) = summary.top_artist.as_deref() {
        detail_parts.push(format!("Главный артист: {artist}"));
    }
    if let Some(track) = summary.top_track.as_deref() {
        let track_line = match summary.top_track_artist.as_deref() {
            Some(a) => format!("Главный трек: {a} — {track}"),
            None => format!("Главный трек: {track}"),
        };
        detail_parts.push(track_line);
    }
    RecapSlide {
        id: "ym-recap-share-outro".to_owned(),
        kind: "outro".to_owned(),
        content_type: "TEXT".to_owned(),
        kicker: Some(title.to_owned()),
        headline: Some("Вот как звучал ваш год".to_owned()),
        badge: summary.percentile_text.clone(),
        detail: (!detail_parts.is_empty()).then(|| detail_parts.join(" · ")),
        action: Some(RecapAction {
            kind: "share".to_owned(),
            label: Some("Поделиться".to_owned()),
            ..RecapAction::default()
        }),
        ..RecapSlide::default()
    }
}

fn format_stat_value(value: &Value) -> (Option<String>, Option<f64>) {
    if let Some(n) = value.as_u64() {
        return (Some(group_u64_spaces(n)), Some(n as f64));
    }
    if let Some(n) = value.as_i64() {
        let abs = n.unsigned_abs();
        let prefix = if n < 0 { "-" } else { "" };
        return (Some(format!("{prefix}{}", group_u64_spaces(abs))), Some(n as f64));
    }
    if let Some(n) = value.as_f64() {
        if !n.is_finite() {
            return (None, None);
        }
        if (n - n.round()).abs() < 1e-4 && n >= 0.0 && n < 1e15 {
            return (Some(group_u64_spaces(n.round() as u64)), Some(n));
        }
        return (Some(format!("{n:.1}").replace('.', ",")), Some(n));
    }
    if let Some(raw) = clean_text(value) {
        if let Ok(n) = raw.replace([' ', '\u{00A0}'], "").parse::<u64>() {
            return (Some(group_u64_spaces(n)), Some(n as f64));
        }
        return (Some(raw), None);
    }
    (None, None)
}

fn group_u64_spaces(n: u64) -> String {
    let raw = n.to_string();
    if raw.len() < 4 {
        return raw;
    }
    let mut out = String::with_capacity(raw.len() + raw.len() / 3);
    for (idx, ch) in raw.chars().rev().enumerate() {
        if idx > 0 && idx % 3 == 0 {
            out.push('\u{00A0}');
        }
        out.push(ch);
    }
    out.chars().rev().collect()
}

fn parse_u64_digits(text: &str) -> Option<u64> {
    let digits: String = text.chars().filter(char::is_ascii_digit).collect();
    (!digits.is_empty()).then(|| digits.parse().ok()).flatten()
}

fn clean_text(value: &Value) -> Option<String> {
    let raw = value.as_str()?;
    let stripped = strip_inline_html(raw);
    let trimmed = stripped.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

fn strip_inline_html(input: &str) -> String {
    let pre = input
        .replace("<br>", " ")
        .replace("<br/>", " ")
        .replace("<br />", " ")
        .replace("</p>", " ");
    let mut out = String::with_capacity(pre.len());
    let mut in_tag = false;
    for ch in pre.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = out
        .replace("&nbsp;", "\u{00A0}")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&mdash;", "—")
        .replace("&ndash;", "–")
        .replace("&laquo;", "«")
        .replace("&raquo;", "»");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn sanitize_color(raw: Option<&str>) -> Option<String> {
    let color = raw?.trim();
    if color.starts_with('#')
        && matches!(color.len(), 4 | 7 | 9)
        && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Some(color.to_owned());
    }
    None
}

fn extract_cover_url(value: &Value, size_px: u16) -> Option<String> {
    let uri = value["uri"]
        .as_str()
        .or_else(|| value["coverUri"].as_str())
        .or_else(|| value["url"].as_str())
        .or_else(|| value.as_str())?;
    normalize_media_url(uri, Some(size_px))
}

fn normalize_media_url(raw: &str, size_px: Option<u16>) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.contains("%%") {
        let formatted = YandexMusicClient::format_cover_url(trimmed, size_px);
        return (!formatted.is_empty()).then_some(formatted);
    }
    if trimmed.starts_with("https://") {
        return Some(trimmed.to_owned());
    }
    if let Some(rest) = trimmed.strip_prefix("http://") {
        return Some(format!("https://{rest}"));
    }
    if let Some(rest) = trimmed.strip_prefix("//") {
        return Some(format!("https://{rest}"));
    }
    Some(format!("https://{}", trimmed.trim_start_matches('/')))
}

fn digits_id(raw: &str) -> Option<String> {
    let head = raw.trim().split(':').next()?.trim();
    (!head.is_empty() && head.bytes().all(|b| b.is_ascii_digit())).then(|| head.to_owned())
}

fn digits_or_composite_id(value: &Value) -> Option<String> {
    if let Some(n) = value.as_u64() {
        return Some(n.to_string());
    }
    let s = value.as_str()?.trim();
    (!s.is_empty()).then(|| s.to_owned())
}

fn digits_id_from_value(value: &Value) -> Option<String> {
    if let Some(n) = value.as_u64() {
        return Some(n.to_string());
    }
    digits_id(value.as_str()?)
}

fn first_artist_id(artists: &Value) -> Option<String> {
    artists
        .as_array()?
        .iter()
        .find_map(|artist| digits_id_from_value(&artist["id"]))
}

fn join_artist_names(artists: &Value) -> Option<String> {
    let names: Vec<_> = artists
        .as_array()?
        .iter()
        .filter_map(|artist| clean_text(&artist["name"]))
        .collect();
    (!names.is_empty()).then(|| names.join(", "))
}

fn is_percentile_text(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains('%') || lower.contains("слушател")
}

fn contains_artist_word(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("артист") || lower.contains("исполнител") || lower.contains("музыкант")
}

fn contains_track_word(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("трек") || lower.contains("песн")
}

fn is_year_playlist_title(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("мой 20") || lower.contains("мой год") || lower.contains("my 20")
}

fn is_pure_count_text(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("раз") || lower.contains("мин") || lower.contains("трек")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::TcpListener;

    #[test]
    fn parses_real_yandex_recap_slides_and_skips_pay_card() {
        let payload = json!({
            "logo": "avatars.mds.yandex.net/get-music-misc/100/logo/%%",
            "slides": [
                {
                    "id": "intro",
                    "meta": {"color": "#eb58c8"},
                    "content": {
                        "type": "TEXT",
                        "data": {
                            "title": "Ваша Распаковка 2026",
                            "subtitle": "Музыка, которая была рядом"
                        }
                    }
                },
                {
                    "id": "minutes",
                    "meta": {"color": "#567bfa"},
                    "content": {
                        "type": "STATS",
                        "data": {
                            "header": "Ваш год в музыке",
                            "stats": [
                                {
                                    "value": 21699,
                                    "valueDescription": "минут слушали музыку",
                                    "footer": "<span>Вы вошли в&nbsp;27% самых активных слушателей</span>"
                                }
                            ]
                        }
                    }
                },
                {
                    "id": "top-artist",
                    "meta": {"color": "#bb77ff"},
                    "trailer": {
                        "tracks": [
                            {"id": "12345:678", "title": "Любимая песня", "artists": [{"id": 999, "name": "Главный артист"}]}
                        ]
                    },
                    "content": {
                        "type": "SINGLE_ENTITY",
                        "data": {
                            "description": "Главный артист года",
                            "title": "Главный артист",
                            "subtitle": "420 минут вместе",
                            "cover": {"uri": "avatars.mds.yandex.net/get-music-content/1/artist/%%"}
                        }
                    },
                    "button": {
                        "type": "LIKE",
                        "data": {
                            "entityType": "ARTIST",
                            "entityId": "999",
                            "unliked": {"title": "Нравится"},
                            "liked": {"title": "В коллекции"}
                        }
                    }
                },
                {
                    "id": "top-tracks",
                    "content": {
                        "type": "CHART",
                        "data": {
                            "description": "Топ-5 любимых треков",
                            "isOrderVisible": true,
                            "items": [
                                {"title": "Первый трек", "subtitle": "Артист А", "cover": {"uri": "avatars.mds.yandex.net/get-music-content/1/t1/%%"}},
                                {"title": "Второй трек", "subtitle": "Артист Б", "cover": {"uri": "avatars.mds.yandex.net/get-music-content/1/t2/%%"}}
                            ]
                        }
                    }
                },
                {
                    "id": "genres",
                    "content": {
                        "type": "CHART",
                        "data": {
                            "description": "Любимые жанры",
                            "isOrderVisible": true,
                            "items": [
                                {"title": "Инди-рок"},
                                {"title": "Электроника"}
                            ]
                        }
                    }
                },
                {
                    "id": "year-pl",
                    "content": {
                        "type": "SINGLE_ENTITY",
                        "data": {
                            "entityType": "REWIND",
                            "description": "Плейлист года",
                            "title": "Мой 2026",
                            "cover": {"uri": "avatars.mds.yandex.net/get-music-misc/1/pl/%%"}
                        }
                    },
                    "button": {
                        "type": "ACTION",
                        "data": {
                            "title": "Слушать плейлист",
                            "action": {"weblink": "https://music.yandex.ru/users/55/playlists/1001"}
                        }
                    }
                },
                {
                    "id": "upsell",
                    "content": {
                        "type": "PAY_CARD",
                        "data": {"title": "Плюс"}
                    }
                }
            ]
        });

        let recap = parse_recap_slides(&payload, "user", "Распаковка 2026");
        // 6 content slides + appended share outro (PAY_CARD skipped)
        assert_eq!(recap.slides.len(), 7);
        assert_eq!(
            recap.logo_url.as_deref(),
            Some("https://avatars.mds.yandex.net/get-music-misc/100/logo/400x400")
        );
        assert_eq!(recap.slides[1].headline.as_deref(), Some("21\u{00A0}699"));
        assert_eq!(
            recap.slides[1].badge.as_deref(),
            Some("Вы вошли в 27% самых активных слушателей")
        );
        assert_eq!(recap.slides[2].kind, "artist");
        assert!(recap.slides[2].cover_circle);
        assert_eq!(
            recap.slides[2].preview.as_ref().and_then(|p| p.track_id.as_deref()),
            Some("12345")
        );
        assert_eq!(
            recap.slides[2].preview.as_ref().and_then(|p| p.artist_id.as_deref()),
            Some("999")
        );
        assert_eq!(recap.slides[3].kind, "tracks");
        assert_eq!(recap.slides[4].kind, "genres");
        assert_eq!(recap.slides[5].kind, "playlist");
        assert_eq!(recap.playlist.as_ref().and_then(|p| p.owner_uid), Some(55));
        assert_eq!(recap.playlist.as_ref().and_then(|p| p.kind), Some(1001));
        assert_eq!(recap.summary.minutes, Some(21699));
        assert_eq!(
            recap.summary.percentile_text.as_deref(),
            Some("Вы вошли в 27% самых активных слушателей")
        );
        assert_eq!(recap.summary.top_artist.as_deref(), Some("Главный артист"));
        assert_eq!(recap.summary.genres, vec!["Инди-рок", "Электроника"]);
        assert_eq!(recap.slides[6].kind, "outro");
    }

    #[tokio::test]
    async fn falls_back_to_special_campaign_when_user_slides_empty() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));
        let server = tokio::spawn(async move {
            for idx in 0..2 {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut req = String::new();
                socket.read_line(&mut req).await.unwrap();
                loop {
                    let mut line = String::new();
                    socket.read_line(&mut line).await.unwrap();
                    if line == "\r\n" || line.is_empty() {
                        break;
                    }
                }
                let path = req.split_ascii_whitespace().nth(1).unwrap();
                let body = match (idx, path) {
                    (0, "/recap-slides/user") => json!({"result": {"slides": []}}).to_string(),
                    (1, "/recap-slides/special/promo2026") => json!({
                        "slides": [{
                            "id": "stat1",
                            "content": {
                                "type": "STATS",
                                "data": {
                                    "stats": [{"value": 1200, "valueDescription": "минут с музыкой"}]
                                }
                            }
                        }]
                    })
                    .to_string(),
                    other => panic!("unexpected path {other:?}"),
                };
                socket
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
            }
        });

        let recap = api.get_year_recap(Some("promo2026")).await.unwrap();
        assert_eq!(recap.source, "special:promo2026");
        assert_eq!(recap.slides.len(), 2);
        assert_eq!(recap.slides[0].headline.as_deref(), Some("1\u{00A0}200"));
        tokio::time::timeout(std::time::Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
    }
}
