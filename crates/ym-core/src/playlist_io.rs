//! Экспорт и импорт плейлистов и очереди в форматах `.m3u8` / `.txt`.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;

use serde::Serialize;

use crate::api::YandexMusicClient;
use crate::api::models::{Playlist, Track};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImportItem {
    YandexTrackId(String),
    SearchQuery(String),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistImportSummary {
    pub playlist: Playlist,
    pub matched_count: usize,
    pub total_items: usize,
    pub unmatched: Vec<String>,
}

/// Экспортирует треки в формат `#EXTM3U` (UTF-8 `.m3u8`).
pub fn format_m3u8(title: &str, tracks: &[Track], local_path_lookup: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::from("#EXTM3U\n");
    let clean_title = title.replace(['\r', '\n'], " ").trim().to_owned();
    if !clean_title.is_empty() {
        out.push_str(&format!("#PLAYLIST:{clean_title}\n"));
    }
    for track in tracks {
        let secs = track.duration_ms.map_or(-1_i64, |ms| (ms / 1000) as i64);
        let artists = track.artists_display();
        let display = if artists.is_empty() {
            track.title.clone()
        } else {
            format!("{artists} - {}", track.title)
        }
        .replace(['\r', '\n'], " ");
        out.push_str(&format!("#EXTINF:{secs},{display}\n"));
        if track.id.starts_with("local:")
            && let Some(path) = local_path_lookup(&track.id)
        {
            out.push_str(&path);
            out.push('\n');
        } else {
            let clean_id = track.id.split(':').next().unwrap_or(&track.id);
            out.push_str(&format!("https://music.yandex.ru/track/{clean_id}\n"));
        }
    }
    out
}

/// Экспортирует треки в обычный текстовый список `Исполнитель — Трек`.
pub fn format_txt(tracks: &[Track]) -> String {
    let mut out = String::new();
    for track in tracks {
        let artists = track.artists_display();
        if artists.is_empty() {
            out.push_str(&track.title);
        } else {
            out.push_str(&format!("{artists} — {}", track.title));
        }
        out.push('\n');
    }
    out
}

fn extract_yandex_track_id(line: &str) -> Option<String> {
    let pos = line.find("music.yandex.ru/")?;
    let rest = &line[pos + "music.yandex.ru/".len()..];
    let track_part = rest
        .strip_prefix("track/")
        .or_else(|| rest.split("/track/").nth(1))?;
    let digits: String = track_part
        .chars()
        .take_while(|ch| ch.is_ascii_digit())
        .collect();
    (!digits.is_empty()).then_some(digits)
}

/// Разбирает содержимое `.m3u8` / `.m3u` / `.txt` в упорядоченный список ID или поисковых запросов.
pub fn parse_import_items(raw: &str) -> Vec<ImportItem> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let mut pending_extinf: Option<String> = None;

    for raw_line in raw.lines() {
        let line = raw_line.trim().trim_start_matches('\u{feff}');
        if line.is_empty() {
            continue;
        }
        if let Some(meta) = line.strip_prefix("#EXTINF:") {
            if let Some((_, name)) = meta.split_once(',') {
                let clean = name.trim();
                if !clean.is_empty() {
                    pending_extinf = Some(clean.to_owned());
                }
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }

        if let Some(id) = extract_yandex_track_id(line) {
            pending_extinf = None;
            if seen.insert(format!("id:{id}")) {
                items.push(ImportItem::YandexTrackId(id));
            }
            continue;
        }

        let query = if let Some(extinf_name) = pending_extinf.take() {
            extinf_name
        } else if line.contains("://") {
            continue;
        } else {
            let as_path = Path::new(line);
            if as_path.extension().is_some_and(|ext| {
                matches!(
                    ext.to_str().map(str::to_ascii_lowercase).as_deref(),
                    Some("mp3" | "flac" | "m4a" | "aac" | "wav" | "ogg" | "mp4")
                )
            }) {
                as_path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(line)
                    .trim()
                    .to_owned()
            } else {
                line.to_owned()
            }
        };

        if !query.is_empty() && seen.insert(format!("q:{}", query.to_lowercase())) {
            items.push(ImportItem::SearchQuery(query));
        }
    }
    if let Some(trailing) = pending_extinf
        && seen.insert(format!("q:{}", trailing.to_lowercase()))
    {
        items.push(ImportItem::SearchQuery(trailing));
    }
    items
}

/// Находит треки из импортированного списка в каталоге Яндекс Музыки и создаёт новый плейлист.
pub async fn import_playlist_items(
    api: Arc<YandexMusicClient>,
    uid: u64,
    title: &str,
    items: Vec<ImportItem>,
) -> Result<PlaylistImportSummary, String> {
    if items.is_empty() {
        return Err("В файле не найдено ни одного трека для импорта".into());
    }
    let clean_title = title.trim();
    if clean_title.is_empty() || clean_title.chars().count() > 150 {
        return Err("Введите название плейлиста длиной до 150 символов".into());
    }

    let total_items = items.len();
    let direct_ids: Vec<String> = items
        .iter()
        .filter_map(|item| match item {
            ImportItem::YandexTrackId(id) => Some(id.clone()),
            ImportItem::SearchQuery(_) => None,
        })
        .collect();

    let mut direct_albums: std::collections::HashMap<String, Option<String>> =
        std::collections::HashMap::new();
    if !direct_ids.is_empty() {
        for chunk in direct_ids.chunks(50) {
            if let Ok(metas) = api.get_tracks_meta(chunk).await {
                for track in metas {
                    let clean_id = track.id.split(':').next().unwrap_or(&track.id).to_owned();
                    let album_id = track.albums.first().map(|a| a.id.clone());
                    direct_albums.insert(clean_id, album_id);
                }
            }
        }
    }

    let queries: Vec<(usize, String)> = items
        .iter()
        .enumerate()
        .filter_map(|(idx, item)| match item {
            ImportItem::SearchQuery(q) => Some((idx, q.clone())),
            ImportItem::YandexTrackId(_) => None,
        })
        .collect();

    let mut search_matches: std::collections::HashMap<usize, Option<(String, Option<String>)>> =
        std::collections::HashMap::new();
    for chunk in queries.chunks(4) {
        let mut handles = Vec::with_capacity(chunk.len());
        for (idx, query) in chunk {
            let api_ref = api.clone();
            let q = query.clone();
            let i = *idx;
            handles.push(tokio::spawn(async move {
                let matched = api_ref.search_all(&q, 0).await.ok().and_then(|res| {
                    let first = res.tracks.into_iter().next()?;
                    let id = first.id.split(':').next().unwrap_or(&first.id).to_owned();
                    let album = first.albums.first().map(|a| a.id.clone());
                    Some((id, album))
                });
                (i, matched)
            }));
        }
        for handle in handles {
            if let Ok((idx, matched)) = handle.await {
                search_matches.insert(idx, matched);
            }
        }
    }

    let mut resolved: Vec<(String, Option<String>)> = Vec::new();
    let mut seen_ids = HashSet::new();
    let mut unmatched = Vec::new();

    for (idx, item) in items.into_iter().enumerate() {
        match item {
            ImportItem::YandexTrackId(id) => {
                if seen_ids.insert(id.clone()) {
                    let album = direct_albums.get(&id).cloned().flatten();
                    resolved.push((id, album));
                }
            }
            ImportItem::SearchQuery(query) => match search_matches.get(&idx).and_then(Clone::clone) {
                Some((id, album)) => {
                    if seen_ids.insert(id.clone()) {
                        resolved.push((id, album));
                    }
                }
                None => unmatched.push(query),
            },
        }
    }

    if resolved.is_empty() {
        return Err("Не удалось найти ни один трек из файла в Яндекс Музыке".into());
    }

    let mut playlist = api
        .create_playlist(uid, clean_title, false)
        .await
        .map_err(|err| err.to_string())?;
    let next_rev = api
        .add_tracks_to_playlist(uid, playlist.kind, playlist.revision.unwrap_or(1), &resolved)
        .await
        .map_err(|err| err.to_string())?;
    playlist.revision = Some(next_rev);
    let matched_count = resolved.len();
    playlist.track_count = Some(matched_count as u64);

    Ok(PlaylistImportSummary {
        playlist,
        matched_count,
        total_items,
        unmatched,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::models::Artist;

    #[test]
    fn formats_and_re_parses_m3u8_preserving_yandex_ids() {
        let tracks = vec![
            Track {
                id: "123456:789".into(),
                title: "First Track".into(),
                artists: vec![Artist {
                    name: "Artist A".into(),
                    ..Artist::default()
                }],
                duration_ms: Some(185_000),
                ..Track::default()
            },
            Track {
                id: "local:deadbeef01020304".into(),
                title: "Disk Song".into(),
                artists: vec![Artist {
                    name: "Local Artist".into(),
                    ..Artist::default()
                }],
                duration_ms: Some(90_000),
                ..Track::default()
            },
        ];

        let m3u = format_m3u8("Test Mix", &tracks, |id| {
            (id == "local:deadbeef01020304").then(|| "D:\\Music\\Local Artist - Disk Song.flac".into())
        });
        assert!(m3u.starts_with("#EXTM3U\n#PLAYLIST:Test Mix\n"));
        assert!(m3u.contains("https://music.yandex.ru/track/123456\n"));

        let parsed = parse_import_items(&m3u);
        assert_eq!(
            parsed,
            vec![
                ImportItem::YandexTrackId("123456".into()),
                ImportItem::SearchQuery("Local Artist - Disk Song".into()),
            ]
        );
    }

    #[test]
    fn parses_plain_txt_and_deduplicates() {
        let txt = "Daft Punk — Around the World\n# comment\n\nDaft Punk — Around the World\nC:\\Music\\M83 - Midnight City.mp3\n";
        let parsed = parse_import_items(txt);
        assert_eq!(
            parsed,
            vec![
                ImportItem::SearchQuery("Daft Punk — Around the World".into()),
                ImportItem::SearchQuery("M83 - Midnight City".into()),
            ]
        );
    }
}
