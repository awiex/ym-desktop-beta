//! Хранилище и чтение локальных аудиофайлов пользователя с диска (MP3, FLAC, M4A, AAC).

use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};

use rodio::{Decoder, Source};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, StandardTagKey, StandardVisualKey, Visual};
use symphonia::core::probe::Hint;
use tracing::warn;

use crate::api::models::{Album, Artist, Track};
use crate::offline::write_atomic;

const SUPPORTED_EXTS: &[&str] = &["mp3", "flac", "m4a", "aac", "mp4"];
const MAX_COVER_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
#[derive(Default)]
pub struct LocalFileEntry {
    pub id: String,
    pub path: PathBuf,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub ext: String,
    pub sample_rate_hz: Option<u32>,
    pub bitrate_kbps: Option<u32>,
    pub channels: Option<u16>,
    pub cover_path: Option<PathBuf>,
    pub tags_probed: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct LocalFilesManifest {
    entries: Vec<LocalFileEntry>,
}

/// Проверяет, поддерживается ли расширение аудиофайла локальным декодером.
pub fn is_supported_audio_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| SUPPORTED_EXTS.contains(&ext.to_ascii_lowercase().as_str()))
}

/// Строит детерминированный идентификатор `local:<16 hex>` по пути файла.
pub fn local_track_id(path: &Path) -> String {
    let normalized = fs::canonicalize(path)
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .to_lowercase();
    let digest = Sha256::digest(normalized.as_bytes());
    let mut hex = String::with_capacity(16);
    for byte in &digest[..8] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    format!("local:{hex}")
}

/// Разбирает имя файла формата `Artist - Title.mp3` или `Artist — Title.mp3`.
fn parse_filename_meta(path: &Path) -> (String, String) {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Аудиофайл");
    for sep in [" — ", " - ", " – "] {
        if let Some((artist, title)) = stem.split_once(sep) {
            let a = artist.trim();
            let t = title.trim();
            if !a.is_empty() && !t.is_empty() {
                return (a.to_owned(), t.to_owned());
            }
        }
    }
    ("Локальный файл".to_owned(), stem.to_owned())
}

#[derive(Default)]
struct ExtractedMetadata {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    duration_ms: Option<u64>,
    sample_rate_hz: Option<u32>,
    channels: Option<u16>,
    cover_bytes: Option<Vec<u8>>,
    cover_ext: Option<&'static str>,
}

fn sniff_image_ext(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}

fn absorb_metadata_revision(
    rev: &symphonia::core::meta::MetadataRevision,
    out: &mut ExtractedMetadata,
) {
    let mut album_artist: Option<String> = None;
    for tag in rev.tags() {
        let val = tag.value.to_string();
        let trimmed = val.trim();
        if trimmed.is_empty() {
            continue;
        }
        match tag.std_key {
            Some(StandardTagKey::TrackTitle) if out.title.is_none() => {
                out.title = Some(trimmed.to_owned());
            }
            Some(StandardTagKey::Artist) if out.artist.is_none() => {
                out.artist = Some(trimmed.to_owned());
            }
            Some(StandardTagKey::AlbumArtist) if album_artist.is_none() => {
                album_artist = Some(trimmed.to_owned());
            }
            Some(StandardTagKey::Album) if out.album.is_none() => {
                out.album = Some(trimmed.to_owned());
            }
            _ => {}
        }
    }
    if out.artist.is_none() {
        out.artist = album_artist;
    }

    if out.cover_bytes.is_none() {
        let mut best: Option<(&Visual, &'static str)> = None;
        for visual in rev.visuals() {
            if visual.data.is_empty() || visual.data.len() > MAX_COVER_BYTES {
                continue;
            }
            let Some(ext) = sniff_image_ext(&visual.data) else {
                continue;
            };
            if visual.usage == Some(StandardVisualKey::FrontCover) {
                best = Some((visual, ext));
                break;
            }
            if best.is_none() {
                best = Some((visual, ext));
            }
        }
        if let Some((visual, ext)) = best {
            out.cover_bytes = Some(visual.data.to_vec());
            out.cover_ext = Some(ext);
        }
    }
}

fn extract_symphonia_metadata(path: &Path) -> ExtractedMetadata {
    let mut meta = ExtractedMetadata::default();
    let Ok(file) = File::open(path) else {
        return meta;
    };
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(&ext.to_ascii_lowercase());
    }
    let Ok(mut probed) = symphonia::default::get_probe().format(
        &hint,
        mss,
        &FormatOptions::default(),
        &MetadataOptions::default(),
    ) else {
        return meta;
    };

    if let Some(track) = probed.format.default_track() {
        meta.sample_rate_hz = track.codec_params.sample_rate;
        meta.channels = track
            .codec_params
            .channels
            .map(|ch| ch.count().min(usize::from(u16::MAX)) as u16);
        if let (Some(frames), Some(rate)) =
            (track.codec_params.n_frames, track.codec_params.sample_rate)
            && rate > 0
        {
            meta.duration_ms = Some(frames.saturating_mul(1000) / u64::from(rate));
        }
    }

    if let Some(rev) = probed.format.metadata().current() {
        absorb_metadata_revision(rev, &mut meta);
    }
    if let Some(container_meta) = probed.metadata.get()
        && let Some(rev) = container_meta.current()
    {
        absorb_metadata_revision(rev, &mut meta);
    }
    meta
}

fn persist_extracted_cover(
    id: &str,
    covers_dir: Option<&Path>,
    bytes: &[u8],
    ext: &str,
) -> Option<PathBuf> {
    let dir = covers_dir?;
    if fs::create_dir_all(dir).is_err() {
        return None;
    }
    let safe_id = id.strip_prefix("local:").unwrap_or(id);
    let dest = dir.join(format!("{safe_id}.{ext}"));
    if !dest.is_file()
        && let Err(err) = write_atomic(&dest, bytes)
    {
        warn!("не удалось сохранить обложку локального трека: {err}");
        return None;
    }
    Some(dest)
}

/// Проверяет декодируемость локального аудиофайла и извлекает теги/обложку/длительность.
pub fn probe_local_audio(path: &Path, covers_dir: Option<&Path>) -> Result<LocalFileEntry, String> {
    if !is_supported_audio_path(path) {
        return Err(format!(
            "Неподдерживаемый формат файла: {}",
            path.display()
        ));
    }
    let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let file_size_bytes = fs::metadata(&canonical).map(|m| m.len()).unwrap_or(0);
    let file = File::open(&canonical)
        .map_err(|err| format!("Не удалось открыть файл {}: {err}", canonical.display()))?;
    let decoder = Decoder::try_from(BufReader::new(file))
        .map_err(|err| format!("Не удалось декодировать {}: {err}", canonical.display()))?;
    let dec_sample_rate = decoder.sample_rate().get();
    let dec_channels = decoder.channels().get();
    let decoder_duration = decoder
        .total_duration()
        .map(|dur| dur.as_millis() as u64);

    let sym_meta = extract_symphonia_metadata(&canonical);
    let (fallback_artist, fallback_title) = parse_filename_meta(&canonical);
    let id = local_track_id(&canonical);
    let cover_path = match (sym_meta.cover_bytes.as_deref(), sym_meta.cover_ext) {
        (Some(bytes), Some(ext)) => persist_extracted_cover(&id, covers_dir, bytes, ext),
        _ => None,
    };
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_uppercase();
    let duration_ms = sym_meta.duration_ms.or(decoder_duration);
    let bitrate_kbps = duration_ms
        .filter(|&ms| ms >= 1000 && file_size_bytes > 0)
        .map(|ms| ((u128::from(file_size_bytes) * 8) / u128::from(ms)) as u32)
        .filter(|&kbps| kbps > 0);
    Ok(LocalFileEntry {
        id,
        path: canonical,
        title: sym_meta.title.unwrap_or(fallback_title),
        artist: sym_meta.artist.unwrap_or(fallback_artist),
        album: sym_meta.album,
        duration_ms,
        ext,
        sample_rate_hz: sym_meta.sample_rate_hz.or(Some(dec_sample_rate)),
        bitrate_kbps,
        channels: sym_meta.channels.or(Some(dec_channels)),
        cover_path,
        tags_probed: true,
    })
}

impl LocalFileEntry {
    /// Преобразует запись локального файла в модель `Track` для очереди и UI.
    pub fn to_track(&self) -> Track {
        Track {
            id: self.id.clone(),
            title: self.title.clone(),
            artists: vec![Artist {
                id: "local".into(),
                name: self.artist.clone(),
                ..Artist::default()
            }],
            albums: self
                .album
                .as_ref()
                .filter(|title| !title.trim().is_empty())
                .map(|title| Album {
                    title: title.clone(),
                    ..Album::default()
                })
                .into_iter()
                .collect(),
            cover_uri: self
                .cover_path
                .as_ref()
                .filter(|p| p.is_file())
                .map(|p| p.to_string_lossy().into_owned()),
            duration_ms: self.duration_ms,
            available: Some(true),
            ..Track::default()
        }
    }
}

/// Персистентная библиотека локальных аудиофайлов пользователя.
#[derive(Debug, Clone, Default)]
pub struct LocalLibraryStore {
    path: Option<PathBuf>,
    entries: Vec<LocalFileEntry>,
}

impl LocalLibraryStore {
    /// Загружает список локальных файлов из `local_files.json` рядом с настройками.
    pub fn load(manifest_path: Option<PathBuf>) -> Self {
        let mut entries = manifest_path
            .as_deref()
            .and_then(|path| fs::read(path).ok())
            .and_then(|raw| serde_json::from_slice::<LocalFilesManifest>(&raw).ok())
            .map(|m| m.entries)
            .unwrap_or_default();
        entries.retain(|entry| !entry.id.is_empty() && entry.path.is_file());
        Self {
            path: manifest_path,
            entries,
        }
    }

    pub fn entries(&self) -> &[LocalFileEntry] {
        &self.entries
    }

    pub fn entry(&self, track_id: &str) -> Option<&LocalFileEntry> {
        self.entries.iter().find(|entry| entry.id == track_id)
    }

    pub fn tracks(&self) -> Vec<Track> {
        self.entries.iter().map(LocalFileEntry::to_track).collect()
    }

    pub fn stale_paths(&self) -> Vec<PathBuf> {
        self.entries
            .iter()
            .filter(|entry| !entry.tags_probed && entry.path.is_file())
            .map(|entry| entry.path.clone())
            .collect()
    }

    pub fn path_for(&self, track_id: &str) -> Option<PathBuf> {
        self.entries
            .iter()
            .find(|entry| entry.id == track_id)
            .map(|entry| entry.path.clone())
    }

    pub fn upsert_entries(&mut self, incoming: Vec<LocalFileEntry>) {
        for item in incoming {
            if let Some(pos) = self.entries.iter().position(|e| e.id == item.id) {
                self.entries[pos] = item;
            } else {
                self.entries.insert(0, item);
            }
        }
        self.save();
    }

    pub fn remove(&mut self, track_id: &str) -> bool {
        let mut removed_cover: Option<PathBuf> = None;
        let before = self.entries.len();
        self.entries.retain(|entry| {
            if entry.id == track_id {
                removed_cover = entry.cover_path.clone();
                false
            } else {
                true
            }
        });
        if self.entries.len() != before {
            if let Some(path) = removed_cover {
                let _ = fs::remove_file(path);
            }
            self.save();
            true
        } else {
            false
        }
    }

    pub fn clear(&mut self) {
        if !self.entries.is_empty() {
            for entry in self.entries.drain(..) {
                if let Some(path) = entry.cover_path {
                    let _ = fs::remove_file(path);
                }
            }
            self.save();
        }
    }

    fn save(&self) {
        let Some(path) = self.path.as_deref() else {
            return;
        };
        let payload = LocalFilesManifest {
            entries: self.entries.clone(),
        };
        if let Err(err) = serde_json::to_vec_pretty(&payload)
            .map_err(std::io::Error::other)
            .and_then(|bytes| write_atomic(path, &bytes))
        {
            warn!("не удалось сохранить список локальных файлов: {err}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_artist_and_title_from_filename() {
        let (artist, title) = parse_filename_meta(Path::new("Daft Punk - Harder Better.flac"));
        assert_eq!(artist, "Daft Punk");
        assert_eq!(title, "Harder Better");

        let (fallback_artist, solo_title) = parse_filename_meta(Path::new("Track01.mp3"));
        assert_eq!(fallback_artist, "Локальный файл");
        assert_eq!(solo_title, "Track01");
    }

    #[test]
    fn checks_supported_extensions_case_insensitively() {
        assert!(is_supported_audio_path(Path::new("song.FLAC")));
        assert!(is_supported_audio_path(Path::new("mix.m4a")));
        assert!(!is_supported_audio_path(Path::new("notes.txt")));
    }
}
