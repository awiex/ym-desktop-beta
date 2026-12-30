//! Кэширование текстов песен на диск и загрузка локальных sidecar-файлов (`.lrc` / `.txt`).

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::offline::write_atomic;
use crate::settings::AppSettings;

const MAX_LYRICS_FILE_BYTES: u64 = 512 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: Option<u64>,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedLyrics {
    pub synced: bool,
    pub lines: Vec<LyricLine>,
}

fn strip_word_timestamps(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'<'
            && let Some(end_rel) = input[i + 1..].find('>')
        {
            let tag = &input[i + 1..i + 1 + end_rel];
            if parse_timestamp_token(tag).is_some() {
                i += end_rel + 2;
                continue;
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn parse_timestamp_token(token: &str) -> Option<u64> {
    let (mins_str, rest) = token.split_once(':')?;
    if mins_str.is_empty() || mins_str.len() > 3 || !mins_str.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let (secs_str, frac_str) = match rest.split_once(['.', ',']) {
        Some((s, f)) => (s, Some(f)),
        None => (rest, None),
    };
    if secs_str.len() != 2 || !secs_str.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if let Some(f) = frac_str
        && (f.is_empty() || f.len() > 3 || !f.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    let mins: u64 = mins_str.parse().ok()?;
    let secs: u64 = secs_str.parse().ok()?;
    let ms_frac: u64 = match frac_str {
        Some(f) if f.len() == 1 => f.parse::<u64>().ok()? * 100,
        Some(f) if f.len() == 2 => f.parse::<u64>().ok()? * 10,
        Some(f) => f[..3].parse::<u64>().ok()?,
        None => 0,
    };
    Some((mins * 60 + secs) * 1000 + ms_frac)
}

fn is_lrc_metadata_line(line: &str) -> bool {
    let Some(inner) = line.strip_prefix('[').and_then(|s| s.strip_suffix(']')) else {
        return false;
    };
    let Some((tag, _)) = inner.split_once(':') else {
        return false;
    };
    matches!(
        tag.trim().to_ascii_lowercase().as_str(),
        "ar" | "ti" | "al" | "au" | "by" | "length" | "re" | "ve" | "tool" | "id" | "#" | "offset"
    )
}

/// Разбирает LRC (с таймкодами `[mm:ss.xx]`, тегом `[offset:...]`) и обычный текст песни.
pub fn parse_lrc_lyrics(raw: &str) -> ParsedLyrics {
    let cleaned = raw.trim_start_matches('\u{FEFF}').trim();
    if cleaned.is_empty() {
        return ParsedLyrics::default();
    }

    let mut file_offset_ms: i64 = 0;
    let mut timed: Vec<(u64, String)> = Vec::new();
    let mut plain: Vec<LyricLine> = Vec::new();

    for raw_line in cleaned.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(inner) = line.strip_prefix('[').and_then(|s| s.strip_suffix(']'))
            && let Some((tag, val)) = inner.split_once(':')
            && tag.trim().eq_ignore_ascii_case("offset")
        {
            if let Ok(parsed_off) = val.trim().parse::<i64>() {
                file_offset_ms = parsed_off;
            }
            continue;
        }

        let mut times: Vec<u64> = Vec::new();
        let mut cursor = line;
        while let Some(after_open) = cursor.strip_prefix('[') {
            if let Some((tag, rest)) = after_open.split_once(']')
                && let Some(ms) = parse_timestamp_token(tag.trim())
            {
                times.push(ms);
                cursor = rest.trim_start();
                continue;
            }
            break;
        }

        if times.is_empty() {
            if !is_lrc_metadata_line(line) {
                plain.push(LyricLine {
                    time_ms: None,
                    text: line.to_owned(),
                });
            }
            continue;
        }

        let body = strip_word_timestamps(cursor).trim().to_owned();
        if body.is_empty() {
            continue;
        }
        for ms in times {
            let adjusted = (ms.min(i64::MAX as u64) as i64)
                .saturating_add(file_offset_ms)
                .max(0) as u64;
            timed.push((adjusted, body.clone()));
        }
    }

    if !timed.is_empty() {
        timed.sort_by_key(|(ms, _)| *ms);
        return ParsedLyrics {
            synced: true,
            lines: timed
                .into_iter()
                .map(|(ms, text)| LyricLine {
                    time_ms: Some(ms),
                    text,
                })
                .collect(),
        };
    }

    ParsedLyrics {
        synced: false,
        lines: plain,
    }
}

/// Извлекает путь к файлу из локального идентификатора `local:<path>`.
pub fn parse_local_track_path(track_id: &str) -> Option<PathBuf> {
    let raw = track_id.strip_prefix("local:")?.trim();
    if raw.is_empty() {
        return None;
    }
    Some(PathBuf::from(raw))
}

fn read_text_bounded(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_LYRICS_FILE_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let cleaned = text.trim_start_matches('\u{FEFF}').trim();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.to_owned())
    }
}

/// Ищет рядом с локальным аудиофайлом одноимённый `.lrc` или `.txt` файл с текстом.
pub fn load_local_sidecar_lyrics(track_id: &str) -> Option<String> {
    let audio_path = parse_local_track_path(track_id)?;
    load_local_sidecar_for_path(&audio_path)
}

pub fn load_local_sidecar_for_path(audio_path: &Path) -> Option<String> {
    for ext in ["lrc", "LRC", "txt", "TXT"] {
        let candidate = audio_path.with_extension(ext);
        if let Some(text) = read_text_bounded(&candidate) {
            return Some(text);
        }
    }
    None
}

fn sanitize_track_key(track_id: &str) -> Option<String> {
    let trimmed = track_id.trim();
    if trimmed.is_empty() || trimmed.starts_with("local:") {
        return None;
    }
    let key: String = trimmed
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if key.is_empty() {
        None
    } else {
        Some(key)
    }
}

fn cache_file_path_in(dir: &Path, track_id: &str) -> Option<PathBuf> {
    let key = sanitize_track_key(track_id)?;
    Some(dir.join(format!("{key}.lrc")))
}

/// Проверяет, является ли текст заглушкой Яндекс Плюса вместо реального текста песни.
pub fn is_plus_required_lyrics_stub(raw: &str) -> bool {
    let cleaned = raw.trim_start_matches('\u{FEFF}').trim();
    if cleaned.is_empty() {
        return false;
    }
    let parsed = parse_lrc_lyrics(cleaned);
    let lines: Vec<&str> = parsed
        .lines
        .iter()
        .map(|line| line.text.trim())
        .filter(|text| !text.is_empty())
        .collect();
    if lines.is_empty() || lines.len() > 4 {
        return false;
    }
    let normalized = lines.join(" ").to_lowercase().replace('ё', "е");
    if normalized.chars().count() > 240 {
        return false;
    }
    let mentions_plus = normalized.contains("плюс") || normalized.contains("plus");
    let mentions_subscription = normalized.contains("подписк")
        || normalized.contains("подключ")
        || normalized.contains("оформ")
        || normalized.contains("доступ")
        || normalized.contains("subscribe")
        || normalized.contains("subscription");
    let mentions_lyrics = normalized.contains("текст") || normalized.contains("lyric");
    normalized.contains("подключите подписку на плюс")
        || normalized.contains("подключите яндекс плюс")
        || normalized.contains("оформите подписку на плюс")
        || normalized.contains("оформите яндекс плюс")
        || normalized.contains("subscribe to yandex plus")
        || (mentions_plus && mentions_subscription && mentions_lyrics)
}

fn read_cached_lyrics_in(dir: &Path, track_id: &str) -> Option<String> {
    let path = cache_file_path_in(dir, track_id)?;
    let text = read_text_bounded(&path)?;
    if is_plus_required_lyrics_stub(&text) {
        let _ = fs::remove_file(&path);
        return None;
    }
    Some(text)
}

fn write_cached_lyrics_in(dir: &Path, track_id: &str, text: &str) {
    let cleaned = text.trim_start_matches('\u{FEFF}').trim();
    if cleaned.is_empty()
        || cleaned.len() as u64 > MAX_LYRICS_FILE_BYTES
        || is_plus_required_lyrics_stub(cleaned)
    {
        return;
    }
    let Some(path) = cache_file_path_in(dir, track_id) else {
        return;
    };
    let _ = write_atomic(&path, cleaned.as_bytes());
}

/// Читает сохранённый на диске текст трека по `track_id`.
pub fn read_cached_lyrics(track_id: &str) -> Option<String> {
    let dir = AppSettings::lyrics_cache_dir()?;
    read_cached_lyrics_in(&dir, track_id)
}

/// Атомарно сохраняет текст трека в локальный кэш на диске.
pub fn write_cached_lyrics(track_id: &str, text: &str) {
    let Some(dir) = AppSettings::lyrics_cache_dir() else {
        return;
    };
    write_cached_lyrics_in(&dir, track_id, text);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let dir = std::env::temp_dir().join(format!("ym_lyrics_test_{name}_{nanos}"));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn loads_lrc_before_txt_and_strips_bom() {
        let dir = make_temp_dir("sidecar");
        let audio = dir.join("song.mp3");
        let lrc = dir.join("song.lrc");
        let txt = dir.join("song.txt");
        let _ = fs::write(&audio, b"mp3");
        let _ = fs::write(&txt, "Plain text fallback");
        let _ = fs::write(&lrc, "\u{FEFF}[00:10.00] First line\n");

        let loaded = load_local_sidecar_for_path(&audio);
        assert_eq!(loaded.as_deref(), Some("[00:10.00] First line"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cache_key_sanitizes_separators() {
        let dir = make_temp_dir("sanitize");
        let path = cache_file_path_in(&dir, "../evil:track/123").expect("path");
        assert!(path.ends_with("___evil_track_123.lrc"));
        assert!(sanitize_track_key("local:C:\\music\\a.mp3").is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_synced_lrc_with_offset_and_word_tags() {
        let lrc = "\u{FEFF}[offset:500]\n[00:12.30][01:02.0]  Line <00:12.40>one \n[00:05.50] Intro";
        let parsed = parse_lrc_lyrics(lrc);
        assert!(parsed.synced);
        assert_eq!(parsed.lines.len(), 3);
        assert_eq!(parsed.lines[0].time_ms, Some(6000));
        assert_eq!(parsed.lines[0].text, "Intro");
        assert_eq!(parsed.lines[1].time_ms, Some(12800));
        assert_eq!(parsed.lines[1].text, "Line one");
        assert_eq!(parsed.lines[2].time_ms, Some(62500));

        let plain = parse_lrc_lyrics("[ar: Daft Punk]\n[ti: Harder Better]\nLine A\n[Chorus: Part 1]\nLine B");
        assert!(!plain.synced);
        assert_eq!(plain.lines.len(), 3);
        assert_eq!(plain.lines[0].text, "Line A");
        assert_eq!(plain.lines[1].text, "[Chorus: Part 1]");
        assert_eq!(plain.lines[2].time_ms, None);
    }

    #[test]
    fn filters_and_evicts_plus_required_lyrics_stubs() {
        assert!(is_plus_required_lyrics_stub(
            "[00:00.00] Подключите подписку на Плюс, чтобы видеть тексты песен"
        ));
        assert!(is_plus_required_lyrics_stub(
            "Подключите подписку на Плюс, чтобы видеть тексты песен"
        ));
        assert!(!is_plus_required_lyrics_stub(
            "[00:05.00] Первый куплет\n[00:10.00] Плюс один шаг до рассвета\n[00:15.00] Припев\n[00:20.00] Текст продолжается\n[00:25.00] Финал"
        ));

        let dir = make_temp_dir("plus_stub");
        write_cached_lyrics_in(
            &dir,
            "101",
            "[00:00.00] Подключите подписку на Плюс, чтобы видеть тексты песен",
        );
        assert!(read_cached_lyrics_in(&dir, "101").is_none());

        let stale_path = cache_file_path_in(&dir, "202").expect("path");
        let _ = fs::write(
            &stale_path,
            "Подключите подписку на Плюс, чтобы видеть тексты песен",
        );
        assert!(read_cached_lyrics_in(&dir, "202").is_none());
        assert!(!stale_path.exists());

        write_cached_lyrics_in(&dir, "303", "[00:01.00] Настоящий текст песни");
        assert_eq!(
            read_cached_lyrics_in(&dir, "303").as_deref(),
            Some("[00:01.00] Настоящий текст песни")
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
