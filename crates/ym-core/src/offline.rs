use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::api::models::{AccountAbout, Playlist, Track};
use crate::config::AudioQuality;

pub(crate) const PLUS_REQUIRED: &str = "Офлайн-загрузка доступна с подпиской Яндекс Плюс";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineTrack {
    pub track: Track,
    pub cover_path: Option<PathBuf>,
    pub quality: AudioQuality,
    pub bytes: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineLibrary {
    pub tracks: Vec<OfflineTrack>,
    pub playlists: Vec<OfflinePlaylist>,
    pub used_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflinePlaylist {
    pub owner: u64,
    pub kind: u64,
    pub title: String,
    pub track_ids: Vec<String>,
    pub cover_path: Option<PathBuf>,
}

#[derive(Clone, Deserialize, Serialize)]
struct SavedPlaylist {
    owner: u64,
    kind: u64,
    title: String,
    track_ids: Vec<String>,
    cover: Option<(Uuid, Cover)>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Entry {
    track: Track,
    quality: AudioQuality,
    audio_file: Uuid,
    audio_bytes: u64,
    audio_digest: [u8; 32],
    cover: Option<Cover>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Cover {
    format: CoverFormat,
    bytes: u64,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
enum CoverFormat {
    Jpeg,
    Png,
    Webp,
}

impl CoverFormat {
    fn detect(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
            Some(Self::Jpeg)
        } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            Some(Self::Png)
        } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            Some(Self::Webp)
        } else {
            None
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Self::Jpeg => "jpg",
            Self::Png => "png",
            Self::Webp => "webp",
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
struct SavedAccount {
    profile: AccountAbout,
    credential_digest: [u8; 32],
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Index {
    account: Option<SavedAccount>,
    tracks: BTreeMap<u64, Vec<Entry>>,
    playlists: BTreeMap<u64, Vec<SavedPlaylist>>,
}

#[derive(Clone)]
pub(crate) struct OfflineStore {
    directory: Option<PathBuf>,
    index: Arc<Mutex<io::Result<Index>>>,
}

impl OfflineStore {
    pub fn open(directory: Option<PathBuf>) -> Self {
        let index = directory
            .as_ref()
            .ok_or_else(|| io::Error::other("папка скачанного недоступна"))
            .and_then(
                |directory| match fs::read(directory.join("offline_index.json")) {
                    Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
                    Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Index::default()),
                    Err(error) => Err(error),
                },
            );
        Self {
            directory,
            index: Arc::new(Mutex::new(index)),
        }
    }

    fn directory(&self) -> io::Result<&Path> {
        self.directory
            .as_deref()
            .ok_or_else(|| io::Error::other("папка скачанного недоступна"))
    }

    pub fn relocate(
        &self,
        directory: PathBuf,
        save_settings: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<Self> {
        let source = self.directory()?;
        fs::create_dir_all(&directory)?;
        let target_root = directory.canonicalize()?;
        if let Ok(source_root) = source.canonicalize() {
            if source_root == target_root {
                save_settings()?;
                return Ok(self.clone());
            }
            if target_root.starts_with(source_root.join("covers")) {
                return Err(io::Error::other("Выберите папку вне каталога обложек"));
            }
        }

        let target_index = directory.join("offline_index.json");
        if target_index.symlink_metadata().is_ok() {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "В этой папке уже есть библиотека скачанного",
            ));
        }
        let state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_ref().map_err(index_error)?;
        let mut files = std::collections::BTreeSet::new();
        for entry in index.tracks.values().flatten() {
            files.insert(audio_path(source, entry.audio_file));
            if let Some(cover) = &entry.cover {
                files.insert(cover_path(source, entry.audio_file, cover.format));
            }
        }
        for playlist in index.playlists.values().flatten() {
            if let Some((id, cover)) = &playlist.cover {
                files.insert(cover_path(source, *id, cover.format));
            }
        }

        let mut created = Vec::new();
        let result = (|| {
            for path in &files {
                let relative = path.strip_prefix(source).map_err(|_| {
                    io::Error::other("Файл скачанного находится за пределами библиотеки")
                })?;
                let target = directory.join(relative);
                let parent = target.parent().ok_or_else(|| {
                    io::Error::other("Не удалось определить папку файла скачанного")
                })?;
                fs::create_dir_all(parent)?;
                if !parent.canonicalize()?.starts_with(&target_root) {
                    return Err(io::Error::other(
                        "Папка обложек находится за пределами выбранной папки",
                    ));
                }
                if !path.symlink_metadata()?.is_file() {
                    return Err(io::Error::other(format!(
                        "Файл скачанного недоступен: {}",
                        path.display()
                    )));
                }
                let mut input = fs::File::open(path)?;
                let mut output = fs::File::create_new(&target)?;
                created.push(target);
                io::copy(&mut input, &mut output)?;
                output.sync_all()?;
            }
            let mut output = fs::File::create_new(&target_index)?;
            created.push(target_index);
            serde_json::to_writer(&mut output, index)?;
            output.sync_all()?;
            drop(output);
            save_settings()
        })();
        if let Err(error) = result {
            for path in created.into_iter().rev() {
                remove_file(&path);
            }
            return Err(error);
        }

        remove_file(&source.join("offline_index.json"));
        for path in files {
            remove_file(&path);
        }
        Ok(Self {
            directory: Some(directory),
            index: Arc::clone(&self.index),
        })
    }

    fn save(&self, index: &Index) -> io::Result<()> {
        write_atomic(
            &self.directory()?.join("offline_index.json"),
            &serde_json::to_vec(index)?,
        )
    }

    pub fn remember_account(&self, profile: AccountAbout, token: &str) -> io::Result<()> {
        let mut state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_mut().map_err(|error| index_error(error))?;
        let mut updated = index.clone();
        updated.account = Some(SavedAccount {
            profile,
            credential_digest: digest(token.as_bytes()),
        });
        self.save(&updated)?;
        *index = updated;
        Ok(())
    }

    pub fn offline_account(&self, token: &str) -> Option<AccountAbout> {
        let state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let account = state.as_ref().ok()?.account.as_ref()?;
        (account.credential_digest == digest(token.as_bytes()) && account.profile.has_plus)
            .then(|| account.profile.clone())
    }

    pub fn forget_account(&self, token: Option<&str>) -> io::Result<()> {
        let mut state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_mut().map_err(|error| index_error(error))?;
        if index.account.as_ref().is_some_and(|account| {
            token.is_none_or(|token| account.credential_digest == digest(token.as_bytes()))
        }) {
            let mut updated = index.clone();
            updated.account = None;
            self.save(&updated)?;
            *index = updated;
        }
        Ok(())
    }

    pub fn list(&self, uid: u64) -> io::Result<OfflineLibrary> {
        let directory = self.directory()?;
        let state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_ref().map_err(index_error)?;
        let mut result = OfflineLibrary::default();
        for entry in index.tracks.get(&uid).into_iter().flatten().rev() {
            let cover_path = entry
                .cover
                .as_ref()
                .map(|cover| cover_path(directory, entry.audio_file, cover.format));
            let bytes = entry.audio_bytes + entry.cover.as_ref().map_or(0, |cover| cover.bytes);
            result.used_bytes += bytes;
            result.tracks.push(OfflineTrack {
                track: entry.track.clone(),
                quality: entry.quality,
                cover_path,
                bytes,
            });
        }
        for playlist in index.playlists.get(&uid).into_iter().flatten().rev() {
            let cover_path = playlist.cover.as_ref().map(|(id, cover)| {
                result.used_bytes += cover.bytes;
                cover_path(directory, *id, cover.format)
            });
            result.playlists.push(OfflinePlaylist {
                owner: playlist.owner,
                kind: playlist.kind,
                title: playlist.title.clone(),
                track_ids: playlist.track_ids.clone(),
                cover_path,
            });
        }
        Ok(result)
    }

    pub fn save_playlist(
        &self,
        uid: u64,
        owner: u64,
        kind: u64,
        playlist: Playlist,
        cover_bytes: Option<Vec<u8>>,
    ) -> io::Result<()> {
        let directory = self.directory()?;
        let track_ids: Vec<_> = playlist
            .tracks
            .into_iter()
            .filter_map(|entry| {
                let id = entry.track.map_or(entry.id, |track| track.id);
                (!id.is_empty()).then_some(id)
            })
            .collect();
        if track_ids.is_empty() {
            return Err(io::Error::other("В плейлисте нет треков для скачивания"));
        }

        let mut state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_mut().map_err(|error| index_error(error))?;
        let mut updated = index.clone();
        let playlists = updated.playlists.entry(uid).or_default();
        let old = playlists
            .iter()
            .position(|saved| (saved.owner, saved.kind) == (owner, kind))
            .map(|position| playlists.remove(position));
        let mut cover = old.as_ref().and_then(|saved| saved.cover.clone());
        let mut new_path = None;
        if let Some((bytes, format)) =
            cover_bytes.and_then(|bytes| CoverFormat::detect(&bytes).map(|format| (bytes, format)))
        {
            let id = Uuid::new_v4();
            let path = cover_path(directory, id, format);
            write_atomic(&path, &bytes)?;
            new_path = Some(path);
            cover = Some((
                id,
                Cover {
                    format,
                    bytes: bytes.len() as u64,
                },
            ));
        }
        playlists.push(SavedPlaylist {
            owner,
            kind,
            title: playlist.title,
            track_ids,
            cover,
        });
        if let Err(error) = self.save(&updated) {
            if let Some(path) = new_path {
                remove_file(&path);
            }
            return Err(error);
        }
        *index = updated;
        if new_path.is_some()
            && let Some((id, cover)) = old.and_then(|saved| saved.cover)
        {
            remove_file(&cover_path(directory, id, cover.format));
        }
        Ok(())
    }

    fn entry(&self, uid: u64, id: &str) -> Option<Entry> {
        let state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        state
            .as_ref()
            .ok()?
            .tracks
            .get(&uid)?
            .iter()
            .find(|item| item.track.id == id)
            .cloned()
    }

    pub fn contains(&self, uid: u64, id: &str) -> bool {
        self.entry(uid, id).is_some()
    }

    pub fn read(&self, uid: u64, id: &str) -> Option<Arc<[u8]>> {
        let entry = self.entry(uid, id)?;
        let path = audio_path(self.directory().ok()?, entry.audio_file);
        let metadata = path.symlink_metadata().ok()?;
        if !metadata.is_file() || metadata.len() != entry.audio_bytes {
            return None;
        }
        let bytes = fs::read(path).ok()?;
        (digest(&bytes) == entry.audio_digest).then(|| Arc::from(bytes))
    }

    pub fn insert(
        &self,
        uid: u64,
        track: Track,
        quality: AudioQuality,
        audio: &[u8],
        cover_bytes: Option<Vec<u8>>,
    ) -> io::Result<()> {
        let directory = self.directory()?;
        let mut state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_mut().map_err(|error| index_error(error))?;
        let cover =
            cover_bytes.and_then(|bytes| CoverFormat::detect(&bytes).map(|format| (format, bytes)));
        let mut updated = index.clone();
        let entries = updated.tracks.entry(uid).or_default();
        let old = entries
            .iter()
            .position(|entry| entry.track.id == track.id)
            .map(|pos| entries.remove(pos));
        let entry = Entry {
            track,
            quality,
            audio_file: Uuid::new_v4(),
            audio_bytes: audio.len() as u64,
            audio_digest: digest(audio),
            cover: cover.as_ref().map(|(format, bytes)| Cover {
                format: *format,
                bytes: bytes.len() as u64,
            }),
        };
        entries.push(entry.clone());
        let result = (|| {
            write_atomic(&audio_path(directory, entry.audio_file), audio)?;
            if let Some((format, bytes)) = cover {
                write_atomic(&cover_path(directory, entry.audio_file, format), &bytes)?;
            }
            self.save(&updated)
        })();
        if result.is_err() {
            remove_files(directory, &entry);
            return result;
        }
        *index = updated;
        if let Some(old) = old {
            remove_files(directory, &old);
        }
        Ok(())
    }

    pub fn remove(&self, uid: u64, id: Option<&str>) -> io::Result<()> {
        let directory = self.directory()?;
        let mut state = self.index.lock().unwrap_or_else(|e| e.into_inner());
        let index = state.as_mut().map_err(|error| index_error(error))?;
        let (removed, retained): (Vec<_>, Vec<_>) = index
            .tracks
            .get(&uid)
            .into_iter()
            .flatten()
            .cloned()
            .partition(|entry| id.is_none_or(|id| id == entry.track.id));
        if removed.is_empty() && (id.is_some() || !index.playlists.contains_key(&uid)) {
            return Ok(());
        }
        let mut updated = index.clone();
        let removed_playlists = if id.is_none() {
            updated.playlists.remove(&uid)
        } else {
            None
        };
        if retained.is_empty() {
            updated.tracks.remove(&uid);
        } else {
            updated.tracks.insert(uid, retained);
        }
        self.save(&updated)?;
        *index = updated;
        for entry in removed {
            remove_files(directory, &entry);
        }
        for (id, cover) in removed_playlists
            .into_iter()
            .flatten()
            .filter_map(|saved| saved.cover)
        {
            remove_file(&cover_path(directory, id, cover.format));
        }
        Ok(())
    }
}

fn index_error(error: &io::Error) -> io::Error {
    io::Error::new(
        error.kind(),
        format!("не удалось открыть индекс скачанного: {error}"),
    )
}

fn digest(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

fn audio_path(directory: &Path, id: Uuid) -> PathBuf {
    directory.join(format!("{id}.audio"))
}

fn cover_path(directory: &Path, id: Uuid, format: CoverFormat) -> PathBuf {
    directory
        .join("covers")
        .join(format!("{id}.{}", format.extension()))
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::io::Write;
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("Не удалось определить родительскую папку"))?;
    fs::create_dir_all(parent)?;
    let temp = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
    let result = (|| {
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

fn remove_files(directory: &Path, entry: &Entry) {
    let cover = entry
        .cover
        .as_ref()
        .map(|cover| cover_path(directory, entry.audio_file, cover.format));
    for path in std::iter::once(audio_path(directory, entry.audio_file)).chain(cover) {
        remove_file(&path);
    }
}

fn remove_file(path: &Path) {
    if let Err(error) = fs::remove_file(path)
        && error.kind() != io::ErrorKind::NotFound
    {
        tracing::warn!(
            "не удалось удалить скачанный файл {}: {error}",
            path.display()
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relocation_commits_only_after_saving_settings() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("offline-relocation-test-{}", Uuid::new_v4()));
        let original = root.join("original");
        let target = root.join("custom");
        let store = OfflineStore::open(Some(original.clone()));
        let track = Track {
            id: "42".into(),
            ..Default::default()
        };
        let cover = b"\x89PNG\r\n\x1a\n".to_vec();
        store
            .insert(
                7,
                track,
                AudioQuality::Hq,
                b"track audio",
                Some(cover.clone()),
            )
            .unwrap();
        fs::write(original.join("keep.txt"), b"unrelated").unwrap();

        let failed = store.relocate(target.clone(), || Err(io::Error::other("settings")));
        assert!(failed.is_err());
        assert!(original.join("offline_index.json").exists());
        assert!(!target.join("offline_index.json").exists());
        assert_eq!(store.read(7, "42").unwrap().as_ref(), b"track audio");

        drop(store.relocate(target.clone(), || Ok(())).unwrap());
        assert!(!original.join("offline_index.json").exists());
        assert_eq!(fs::read(original.join("keep.txt")).unwrap(), b"unrelated");
        let reopened = OfflineStore::open(Some(target.clone()));
        assert_eq!(reopened.read(7, "42").unwrap().as_ref(), b"track audio");
        let library = reopened.list(7).unwrap();
        let artwork = library.tracks[0].cover_path.as_ref().unwrap();
        assert!(artwork.starts_with(target));
        assert_eq!(fs::read(artwork).unwrap(), cover);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn offline_playlist_keeps_order_and_cover_after_reopening_and_clears_with_library() {
        let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("offline-playlist-test-{}", Uuid::new_v4()));
        let store = OfflineStore::open(Some(directory.clone()));
        let playlist = Playlist {
            title: "Плейлист".into(),
            tracks: ["1", "2", "1"]
                .into_iter()
                .map(|id| crate::api::models::PlaylistTrackItem {
                    id: id.into(),
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        };
        let cover = b"\x89PNG\r\n\x1a\n".to_vec();
        store
            .save_playlist(7, 42, 3, playlist.clone(), Some(cover.clone()))
            .unwrap();
        store.save_playlist(7, 42, 3, playlist, None).unwrap();
        drop(store);

        let restored = OfflineStore::open(Some(directory.clone()));
        let library = restored.list(7).unwrap();
        assert_eq!(library.playlists.len(), 1);
        assert_eq!(library.playlists[0].track_ids, ["1", "2", "1"]);
        let path = library.playlists[0].cover_path.as_ref().unwrap();
        assert_eq!(fs::read(path).unwrap(), cover);
        assert!(restored.list(42).unwrap().playlists.is_empty());
        restored.remove(7, None).unwrap();
        assert!(restored.list(7).unwrap().playlists.is_empty());
        assert!(!path.exists());
        fs::remove_dir_all(directory).unwrap();
    }

    #[tokio::test]
    async fn downloads_survive_restart_and_cache_clear_and_are_isolated_by_account() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("offline-test-{}", Uuid::new_v4()));
        let directory = root.join("offline_tracks");
        let store = OfflineStore::open(Some(directory.clone()));
        let temporary =
            crate::audio_cache::DiskAudioCache::new(Some(root.join("audio_cache")), 512);
        temporary.initialize().await.unwrap();
        let key = crate::audio_cache::AudioCacheKey::new(7, "42", AudioQuality::Hq);
        temporary
            .record(
                key.clone(),
                temporary.generation(),
                Arc::from(&b"temporary"[..]),
            )
            .await
            .unwrap();
        let track = Track {
            id: "42".into(),
            title: "Тест".into(),
            ..Track::default()
        };
        let cover = b"\x89PNG\r\n\x1a\n".to_vec();
        store
            .insert(
                7,
                track.clone(),
                AudioQuality::Hq,
                b"saved audio",
                Some(cover.clone()),
            )
            .unwrap();
        store
            .insert(8, track, AudioQuality::Nq, b"other account", None)
            .unwrap();
        temporary.clear().await.unwrap();
        assert!(temporary.read(key).await.unwrap().is_none());
        let first = store.list(7).unwrap();
        let cover_path = first.tracks[0].cover_path.as_ref().unwrap();
        assert_eq!(fs::read(cover_path).unwrap(), cover);
        assert_eq!(first.used_bytes, 19);
        let audio_file = store.entry(7, "42").unwrap().audio_file;
        drop(store);

        let store = OfflineStore::open(Some(directory.clone()));
        assert_eq!(store.list(7).unwrap().tracks[0].quality, AudioQuality::Hq);
        assert_eq!(&*store.read(7, "42").unwrap(), b"saved audio");
        assert_eq!(&*store.read(8, "42").unwrap(), b"other account");
        let audio_path = audio_path(&directory, audio_file);
        fs::write(&audio_path, b"bad!! audio").unwrap();
        assert!(store.read(7, "42").is_none());
        assert_eq!(store.list(7).unwrap().tracks.len(), 1);
        store.remove(7, None).unwrap();
        assert!(store.list(7).unwrap().tracks.is_empty());
        assert!(!audio_path.exists() && !cover_path.exists());
        assert!(store.read(8, "42").is_some());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn offline_login_requires_the_same_credential_and_a_verified_plus_profile() {
        let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("offline-auth-test-{}", Uuid::new_v4()));
        let store = OfflineStore::open(Some(directory.clone()));
        let mut profile = AccountAbout {
            uid: 7,
            has_plus: true,
            ..AccountAbout::default()
        };
        store
            .remember_account(profile.clone(), "verified-token")
            .unwrap();
        let restored = OfflineStore::open(Some(directory.clone()));
        assert_eq!(restored.offline_account("verified-token").unwrap().uid, 7);
        assert!(restored.offline_account("other-token").is_none());
        restored.forget_account(Some("other-token")).unwrap();
        assert!(restored.offline_account("verified-token").is_some());
        profile.has_plus = false;
        restored
            .remember_account(profile, "verified-token")
            .unwrap();
        assert!(restored.offline_account("verified-token").is_none());
        restored.forget_account(None).unwrap();
        assert!(
            OfflineStore::open(Some(directory.clone()))
                .offline_account("verified-token")
                .is_none()
        );
        fs::remove_dir_all(directory).unwrap();
    }
}
