//! Фильтрация и сортировка каталога треков на стороне Rust (`ym-core`),
//! уменьшающая дублирование вычислительной логики в JS-слое.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::api::models::Track;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LikedFilterMode {
    #[default]
    All,
    Offline,
    Explicit,
    Clean,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LikedSortMode {
    #[default]
    Recent,
    Oldest,
    Title,
    Artist,
    Duration,
}

pub fn is_explicit_track(track: &Track) -> bool {
    track
        .content_warning
        .as_deref()
        .is_some_and(|warning| warning.eq_ignore_ascii_case("explicit"))
}

pub fn track_matches_query(track: &Track, query_lower: &str) -> bool {
    if query_lower.is_empty() {
        return true;
    }
    if track.title.to_lowercase().contains(query_lower) {
        return true;
    }
    if track
        .artists
        .iter()
        .any(|artist| artist.name.to_lowercase().contains(query_lower))
    {
        return true;
    }
    track
        .albums
        .iter()
        .any(|album| album.title.to_lowercase().contains(query_lower))
}

/// Возвращает индексы треков в `tracks`, удовлетворяющие текстовому фильтру.
pub fn filter_track_indices(tracks: &[Track], query: &str) -> Vec<usize> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return (0..tracks.len()).collect();
    }
    tracks
        .iter()
        .enumerate()
        .filter(|(_, track)| track_matches_query(track, &q))
        .map(|(idx, _)| idx)
        .collect()
}

/// Фильтрует и сортирует треки раздела «Мне нравится», возвращая исходные индексы.
pub fn filter_and_sort_liked_indices(
    tracks: &[Track],
    offline_ids: &HashSet<String>,
    mode: LikedFilterMode,
    sort: LikedSortMode,
    query: &str,
) -> Vec<usize> {
    let q = query.trim().to_lowercase();
    let mut indices: Vec<usize> = tracks
        .iter()
        .enumerate()
        .filter(|(_, track)| {
            let mode_ok = match mode {
                LikedFilterMode::All => true,
                LikedFilterMode::Offline => offline_ids.contains(&track.id),
                LikedFilterMode::Explicit => is_explicit_track(track),
                LikedFilterMode::Clean => !is_explicit_track(track),
            };
            mode_ok && track_matches_query(track, &q)
        })
        .map(|(idx, _)| idx)
        .collect();

    match sort {
        LikedSortMode::Recent => {}
        LikedSortMode::Oldest => indices.reverse(),
        LikedSortMode::Title => indices.sort_by(|&a, &b| {
            tracks[a]
                .title
                .to_lowercase()
                .cmp(&tracks[b].title.to_lowercase())
                .then_with(|| tracks[a].title.cmp(&tracks[b].title))
        }),
        LikedSortMode::Artist => indices.sort_by(|&a, &b| {
            let aa = tracks[a].artists.first().map_or("", |x| x.name.as_str());
            let bb = tracks[b].artists.first().map_or("", |x| x.name.as_str());
            aa.to_lowercase()
                .cmp(&bb.to_lowercase())
                .then_with(|| aa.cmp(bb))
        }),
        LikedSortMode::Duration => indices.sort_by(|&a, &b| {
            tracks[a]
                .duration_ms
                .unwrap_or(0)
                .cmp(&tracks[b].duration_ms.unwrap_or(0))
        }),
    }
    indices
}

/// Нормализует границы петли A–B (минимальная длина сегмента — 500 мс).
pub fn normalize_ab_loop(
    start_ms: Option<u64>,
    end_ms: Option<u64>,
) -> (Option<u64>, Option<u64>) {
    match (start_ms, end_ms) {
        (None, None) => (None, None),
        (Some(a), None) => (Some(a), None),
        (None, Some(b)) => (None, Some(b)),
        (Some(a), Some(b)) => {
            let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
            let hi = if hi.saturating_sub(lo) < 500 {
                lo.saturating_add(500)
            } else {
                hi
            };
            (Some(lo), Some(hi))
        }
    }
}

/// Ищет и ранжирует уникальные по `id` треки для палитры команд.
pub fn rank_palette_tracks(tracks: &[Track], query: &str, limit: usize) -> Vec<usize> {
    if limit == 0 {
        return Vec::new();
    }
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Vec::new();
    }

    let mut seen_ids = HashSet::new();
    let mut scored: Vec<(u8, usize)> = Vec::new();
    for (idx, track) in tracks.iter().enumerate() {
        if track.id.is_empty() || !seen_ids.insert(track.id.as_str()) {
            continue;
        }
        let title_lower = track.title.to_lowercase();
        let artists_match_prefix = track
            .artists
            .iter()
            .any(|a| a.name.to_lowercase().starts_with(&q));
        let score = if title_lower == q {
            0
        } else if title_lower.starts_with(&q) {
            1
        } else if artists_match_prefix {
            2
        } else if track_matches_query(track, &q) {
            3
        } else {
            continue;
        };
        scored.push((score, idx));
    }

    scored.sort_by_key(|&(score, idx)| (score, idx));
    scored.truncate(limit);
    scored.into_iter().map(|(_, idx)| idx).collect()
}

/// Убирает дубликаты треков с сохранением первого вхождения по `id`.
pub fn deduplicate_tracks(tracks: &[Track]) -> Vec<Track> {
    let mut seen = HashSet::with_capacity(tracks.len());
    tracks
        .iter()
        .filter(|track| !track.id.is_empty() && seen.insert(track.id.as_str()))
        .cloned()
        .collect()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FolderGroupSummary {
    pub folder: String,
    pub track_ids: Vec<String>,
}

/// Группирует локальные аудиофайлы по родительским папкам (для режима «По папкам»).
pub fn group_local_entries_by_folder(
    entries: &[crate::local_files::LocalFileEntry],
) -> Vec<FolderGroupSummary> {
    let mut order: Vec<String> = Vec::new();
    let mut map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for entry in entries {
        let folder = entry
            .path
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Корень".to_owned());
        if !map.contains_key(&folder) {
            order.push(folder.clone());
        }
        map.entry(folder).or_default().push(entry.id.clone());
    }
    order.sort_by_key(|f| f.to_lowercase());
    order
        .into_iter()
        .map(|folder| FolderGroupSummary {
            track_ids: map.remove(&folder).unwrap_or_default(),
            folder,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::models::{Album, Artist};

    fn make_track(id: &str, title: &str, artist: &str, duration_ms: u64, explicit: bool) -> Track {
        Track {
            id: id.into(),
            title: title.into(),
            artists: vec![Artist {
                name: artist.into(),
                ..Artist::default()
            }],
            albums: vec![Album {
                title: "Album".into(),
                ..Album::default()
            }],
            duration_ms: Some(duration_ms),
            content_warning: explicit.then(|| "explicit".into()),
            ..Track::default()
        }
    }

    #[test]
    fn filters_by_mode_query_and_sorts_consistently() {
        let tracks = vec![
            make_track("1", "Зебра", "Борис", 240_000, true),
            make_track("2", "Альфа", "Антон", 120_000, false),
            make_track("3", "Бета", "Вера", 180_000, false),
        ];
        let mut offline = HashSet::new();
        offline.insert("3".into());

        assert_eq!(
            filter_and_sort_liked_indices(
                &tracks,
                &offline,
                LikedFilterMode::Offline,
                LikedSortMode::Recent,
                "",
            ),
            vec![2]
        );
        assert_eq!(
            filter_and_sort_liked_indices(
                &tracks,
                &offline,
                LikedFilterMode::Clean,
                LikedSortMode::Title,
                "",
            ),
            vec![1, 2]
        );
        assert_eq!(
            filter_and_sort_liked_indices(
                &tracks,
                &offline,
                LikedFilterMode::All,
                LikedSortMode::Duration,
                "",
            ),
            vec![1, 2, 0]
        );
        assert_eq!(filter_track_indices(&tracks, "ВЕРА"), vec![2]);
    }

    #[test]
    fn normalizes_ab_loop_and_ranks_palette_tracks() {
        assert_eq!(normalize_ab_loop(Some(5_000), Some(2_000)), (Some(2_000), Some(5_000)));
        assert_eq!(normalize_ab_loop(Some(1_000), Some(1_100)), (Some(1_000), Some(1_500)));
        assert_eq!(normalize_ab_loop(None, None), (None, None));

        let tracks = vec![
            make_track("1", "My Way Back", "Борис", 200_000, false),
            make_track("1", "My Way Back", "Борис", 200_000, false),
            make_track("2", "Way", "Антон", 180_000, false),
            make_track("3", "Wayfinder", "Вера", 180_000, false),
        ];
        assert_eq!(rank_palette_tracks(&tracks, "way", 5), vec![2, 3, 0]);
        assert_eq!(rank_palette_tracks(&tracks, "way", 2), vec![2, 3]);
    }
}
