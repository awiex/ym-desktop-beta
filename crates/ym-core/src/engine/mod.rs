use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::{Notify, broadcast, mpsc, oneshot, watch};
use tokio::task::JoinHandle;
use tracing::{debug, error, info, warn};

use crate::api::YandexMusicClient;
use crate::api::landing::LandingFeed;
use crate::api::models::WaveStation;
use crate::api::models::{
    AccountAbout, Album, ArtistBriefInfo, Playlist, PlaylistTrackItem, RotorTracksResponse,
    SearchArtist, SearchResults, Track, WaveFilters,
};
use crate::api::pins::PinSnapshot;
use crate::audio_cache::{AudioCacheKey, AudioCacheStatus, CACHE_LIMITS_MB, DiskAudioCache};
use crate::auth::TokenStore;
use crate::config::{AudioQuality, BUILTIN_EQ_PRESETS, EqualizerConfig, find_builtin_eq_preset};
use crate::catalog::{
    FolderGroupSummary, LikedFilterMode, LikedSortMode, filter_and_sort_liked_indices,
    filter_track_indices, group_local_entries_by_folder, normalize_ab_loop, rank_palette_tracks,
};
use crate::discord::{DiscordConfig, DiscordRpcHandle, DiscordStatus, TrackInfo};
use crate::error::{ApiError, YmError};
use crate::local_files::{LocalFileEntry, LocalLibraryStore, probe_local_audio};
use crate::lyrics_cache::{ParsedLyrics, load_local_sidecar_for_path, parse_lrc_lyrics};
use crate::offline::{OfflineLibrary, OfflineStore, PLUS_REQUIRED};
use crate::player::queue::{PlayQueue, RepeatMode};
use crate::player::{
    AudioCommand, AudioDeviceList, AudioHandle, FlacBuffer, PlayerEvent, StreamFormat,
    detect_stream_format, list_output_devices,
};
use crate::playlist_io::{self, PlaylistImportSummary};
use crate::scrobbler;
use crate::settings::{
    AppSettings, CustomEqPreset, DiscordPreferences, PlayerPosition, PlayerSession, SavedWave,
    ScrobblerSettings, TrackBookmark,
};

const AUDIO_CACHE_CAPACITY: usize = 8;
const WEB_TRACK_UNAVAILABLE: &str =
    "Трек недоступен в базовом веб-режиме. Проверьте его доступность в веб-плеере Яндекс Музыки.";
const WEB_WAVE_LIMIT: &str = "Яндекс Музыка ограничила «Мою волну» в веб-режиме. Попробуйте позже.";
const WEB_SKIP_LIMIT: &str =
    "Яндекс Музыка ограничила пропуски в «Моей волне». Дождитесь конца трека или попробуйте позже.";
const LANDING_CACHE_TTL: Duration = Duration::from_secs(15 * 60);

/// Команды от UI / системных медиа-кнопок к оркестратору приложения.
#[derive(Debug)]
pub enum AppCommand {
    SignInWithToken {
        token: String,
        save_to_keyring: bool,
    },
    SignOut,
    StartMyWave,
    StartPinnedWave {
        station: WaveStation,
        request_id: u64,
    },
    SetWaveReactivity {
        visible: bool,
        revision: u64,
    },
    SetWaveSettings {
        filters: WaveFilters,
        request_id: u64,
    },
    PlayTracks {
        tracks: Vec<Track>,
        start_index: usize,
    },
    EnqueueNext(Track),
    EnqueueNextMany(Vec<Track>),
    EditQueue {
        revision: u64,
        edit: QueueEdit,
    },
    PlayAt(usize),
    Play,
    Pause,
    TogglePause,
    Next,
    DislikeTrack {
        track_id: String,
    },
    Prev,
    Seek(Duration),
    SeekBy(i64),
    SetVolume(f32),
    SetRepeat(RepeatMode),
    ToggleShuffle,
    SetEqualizer(EqualizerConfig),
    SetCrossfadeSecs(u8),
    ListAudioDevices(oneshot::Sender<AudioDeviceList>),
    SetAudioDevice(Option<String>),
    ToggleCurrentTrackLike,
    SetDiscordClientId(String),
    SetDiscordPreferences(DiscordPreferences),
    SetWebFreeMode {
        enabled: bool,
        reply: oneshot::Sender<Result<(), String>>,
    },
    SetQuality(AudioQuality),
    Catalog {
        request_id: u64,
        request: CatalogRequest,
    },
    AddTrackToPlaylist {
        uid: u64,
        kind: u64,
        track_id: String,
        album_id: Option<String>,
    },
    EditPlaylist {
        uid: u64,
        edit: PlaylistEdit,
        reply: oneshot::Sender<Result<PlaylistEditResult, String>>,
    },
    SetTrackLiked {
        track_id: String,
        liked: bool,
        reply: oneshot::Sender<Result<(), String>>,
    },
    GetTrackSimilar {
        track_id: String,
        reply: oneshot::Sender<Result<Vec<Track>, String>>,
    },
    GetArtistBrief {
        artist_id: String,
        reply: oneshot::Sender<Result<ArtistBriefInfo, String>>,
    },
    SetArtistLiked {
        artist_id: String,
        liked: bool,
        reply: oneshot::Sender<Result<(), String>>,
    },
    SetCloseAction(Option<bool>),
    SetMiniWindowPosition(Option<(i32, i32)>),
    SetMiniOnTrayMinimize(bool),
    SetMiniCompactMode(bool),
    SetMiniAlwaysOnTop(bool),
    SetLiquidGlass(bool),
    SetLiquidGlassOptions {
        strength: u8,
        opacity: u8,
    },
    SetPlaybackSpeed(f32),
    SetPitchSemitones(f32),
    SetSkipSilence(bool),
    BindDeviceEqPreset {
        device_key: String,
        preset_name: Option<String>,
    },
    GetBuiltinEqPresets(oneshot::Sender<Vec<CustomEqPreset>>),
    ListLocalFileEntries(oneshot::Sender<Vec<LocalFileEntry>>),
    GroupLocalFolders(oneshot::Sender<Vec<FolderGroupSummary>>),
    ParseLrcLyrics {
        raw: String,
        reply: oneshot::Sender<ParsedLyrics>,
    },
    SetAbLoop {
        start_ms: Option<u64>,
        end_ms: Option<u64>,
    },
    RankPaletteTracks {
        tracks: Vec<Track>,
        query: String,
        limit: usize,
        reply: oneshot::Sender<Vec<usize>>,
    },
    QuickSearchCatalog {
        query: String,
        reply: oneshot::Sender<Result<SearchResults, String>>,
    },
    ExportSettings(oneshot::Sender<AppSettings>),
    ImportSettings {
        snapshot: AppSettings,
        reply: oneshot::Sender<Result<AppSettings, String>>,
    },
    SaveCustomEqPreset(CustomEqPreset),
    DeleteCustomEqPreset(String),
    AddTrackBookmark {
        track_id: String,
        position_ms: u64,
        label: String,
        reply: oneshot::Sender<Result<Vec<TrackBookmark>, String>>,
    },
    RemoveTrackBookmark {
        id: String,
        reply: oneshot::Sender<Vec<TrackBookmark>>,
    },
    RecordSearchHistory(String),
    ClearSearchHistory,
    QueryLikedTracks {
        tracks: Vec<Track>,
        mode: LikedFilterMode,
        sort: LikedSortMode,
        query: String,
        reply: oneshot::Sender<Vec<usize>>,
    },
    FilterTrackList {
        tracks: Vec<Track>,
        query: String,
        reply: oneshot::Sender<Vec<usize>>,
    },
    FormatPlaylistExport {
        title: String,
        tracks: Vec<Track>,
        format: String,
        reply: oneshot::Sender<String>,
    },
    ImportPlaylistContent {
        title: String,
        raw: String,
        reply: oneshot::Sender<Result<PlaylistImportSummary, String>>,
    },
    SetScrobblerSettings {
        scrobbler: ScrobblerSettings,
        reply: oneshot::Sender<Result<(), String>>,
    },
    ListLocalFiles(oneshot::Sender<Vec<Track>>),
    AddLocalFiles {
        paths: Vec<PathBuf>,
        reply: oneshot::Sender<Result<Vec<Track>, String>>,
    },
    RemoveLocalFile {
        track_id: String,
        reply: oneshot::Sender<Vec<Track>>,
    },
    ClearLocalFiles(oneshot::Sender<Vec<Track>>),
    SetAudioCacheLimit {
        limit_mb: u32,
        reply: oneshot::Sender<Result<(), String>>,
    },
    ClearAudioCache(oneshot::Sender<Result<(), String>>),
    GetPins {
        uid: u64,
        reply: oneshot::Sender<Result<PinSnapshot, String>>,
    },
    SetPin {
        uid: u64,
        id: Option<u64>,
        playlist_owner: Option<u64>,
        seeds: Option<Vec<String>>,
        pinned: bool,
        reply: oneshot::Sender<Result<(), String>>,
    },
    GetOfflineDirectory(oneshot::Sender<Option<PathBuf>>),
    SetOfflineDirectory {
        directory: Option<PathBuf>,
        reply: oneshot::Sender<Result<PathBuf, String>>,
    },
    GetOfflineTracks(oneshot::Sender<Result<OfflineLibrary, String>>),
    DownloadTrackOffline {
        track_id: String,
        expected_uid: u64,
        reply: OfflineDownloadReply,
    },
    PrepareOfflinePlaylist {
        owner: u64,
        kind: u64,
        expected_uid: u64,
        reply: OfflineReply,
    },
    RemoveTrackOffline {
        track_id: Option<String>,
        reply: oneshot::Sender<Result<OfflineLibrary, String>>,
    },
    FetchLyrics(String),
    GetMiniState(oneshot::Sender<MiniPlaybackSnapshot>),
    SyncUi,
    SaveSession,
    Shutdown,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum QueueEdit {
    Remove { index: usize },
    Clear,
    Move { from: usize, to: usize },
}

#[derive(Debug)]
pub enum PlaylistEdit {
    Create {
        title: String,
        public: bool,
    },
    CreateWithTracks {
        title: String,
        public: bool,
        tracks: Vec<(String, Option<String>)>,
    },
    Delete {
        kind: u64,
    },
    RemoveTrack {
        kind: u64,
        revision: u64,
        index: usize,
        track_id: String,
    },
    AddTracks {
        kind: u64,
        tracks: Vec<(String, Option<String>)>,
    },
    RemoveTracks {
        kind: u64,
        revision: u64,
        items: Vec<(usize, String)>,
    },
    Rename {
        kind: u64,
        title: String,
    },
    MoveTrack {
        kind: u64,
        revision: u64,
        from: usize,
        to: usize,
        track_id: String,
    },
    Deduplicate {
        kind: u64,
    },
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistEditResult {
    playlist: Option<Playlist>,
    revision: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    removed_count: Option<usize>,
}

impl PlaylistEdit {
    async fn apply(self, api: &YandexMusicClient, uid: u64) -> Result<PlaylistEditResult, String> {
        use crate::error::ApiError;

        match self {
            Self::Create { title, public }
                if !title.trim().is_empty() && title.chars().count() <= 150 =>
            {
                api.create_playlist(uid, title.trim(), public)
                    .await
                    .map(|playlist| PlaylistEditResult {
                        playlist: Some(playlist),
                        ..PlaylistEditResult::default()
                    })
            }
            Self::Create { .. } | Self::CreateWithTracks { .. }
                if match &self {
                    Self::CreateWithTracks { title, .. } => {
                        title.trim().is_empty() || title.chars().count() > 150
                    }
                    _ => true,
                } =>
            {
                return Err("Введите название плейлиста длиной до 150 символов".into());
            }
            Self::Rename { kind, title }
                if kind > 0
                    && kind != 3
                    && !title.trim().is_empty()
                    && title.chars().count() <= 150 =>
            {
                api.rename_playlist(uid, kind, title.trim())
                    .await
                    .map(|playlist| PlaylistEditResult {
                        playlist: Some(playlist),
                        ..PlaylistEditResult::default()
                    })
            }
            Self::Rename { .. } => {
                return Err("Введите название плейлиста длиной до 150 символов".into());
            }
            Self::CreateWithTracks {
                title,
                public,
                tracks,
            } => {
                let mut playlist = api
                    .create_playlist(uid, title.trim(), public)
                    .await
                    .map_err(|error| error.to_string())?;
                let yandex_tracks: Vec<(String, Option<String>)> = tracks
                    .into_iter()
                    .filter(|(id, _)| !id.is_empty() && !id.starts_with("local:"))
                    .collect();
                if !yandex_tracks.is_empty() {
                    let next_rev = api
                        .add_tracks_to_playlist(
                            uid,
                            playlist.kind,
                            playlist.revision.unwrap_or(1),
                            &yandex_tracks,
                        )
                        .await
                        .map_err(|error| error.to_string())?;
                    playlist.revision = Some(next_rev);
                    playlist.track_count = Some(yandex_tracks.len() as u64);
                }
                return Ok(PlaylistEditResult {
                    playlist: Some(playlist),
                    ..PlaylistEditResult::default()
                });
            }
            Self::Delete { kind } if kind > 0 && kind != 3 => api
                .delete_playlist(uid, kind)
                .await
                .map(|()| PlaylistEditResult::default()),
            Self::RemoveTrack {
                kind,
                revision,
                index,
                track_id,
            } if kind > 0 && kind != 3 => {
                let playlist = api
                    .get_playlist(uid, kind)
                    .await
                    .map_err(|error| error.to_string())?;
                let entry = playlist.tracks.get(index).filter(|entry| {
                    playlist.revision == Some(revision)
                        && entry
                            .track
                            .as_ref()
                            .map_or(entry.id.as_str(), |track| track.id.as_str())
                            == track_id
                });
                let Some(entry) = entry else {
                    return Err("Плейлист изменился. Выберите трек ещё раз.".into());
                };
                api.remove_playlist_track(uid, kind, revision, index, entry)
                    .await
                    .map(|revision| PlaylistEditResult {
                        revision: Some(revision),
                        ..PlaylistEditResult::default()
                    })
            }
            Self::AddTracks { kind, tracks } if kind > 0 && kind != 3 => {
                let yandex_tracks: Vec<(String, Option<String>)> = tracks
                    .into_iter()
                    .filter(|(id, _)| !id.is_empty() && !id.starts_with("local:"))
                    .collect();
                if yandex_tracks.is_empty() {
                    return Err("Выберите треки из каталога Яндекс Музыки".into());
                }
                let playlist = api
                    .get_playlist(uid, kind)
                    .await
                    .map_err(|error| error.to_string())?;
                let revision = playlist
                    .revision
                    .ok_or_else(|| "Сервис не вернул ревизию плейлиста".to_owned())?;
                let next_rev = api
                    .add_tracks_to_playlist(uid, kind, revision, &yandex_tracks)
                    .await
                    .map_err(|error| error.to_string())?;
                return Ok(PlaylistEditResult {
                    revision: Some(next_rev),
                    removed_count: Some(yandex_tracks.len()),
                    ..PlaylistEditResult::default()
                });
            }
            Self::RemoveTracks {
                kind,
                revision,
                items,
            } if kind > 0 && kind != 3 => {
                let playlist = api
                    .get_playlist(uid, kind)
                    .await
                    .map_err(|error| error.to_string())?;
                if playlist.revision != Some(revision) {
                    return Err("Плейлист изменился. Обновите список и повторите.".into());
                }
                let mut deletions = Vec::with_capacity(items.len());
                for (idx, tid) in items {
                    let Some(entry) = playlist.tracks.get(idx).filter(|entry| {
                        entry
                            .track
                            .as_ref()
                            .map_or(entry.id.as_str(), |t| t.id.as_str())
                            == tid
                    }) else {
                        return Err("Часть выбранных треков не найдена в текущей версии плейлиста.".into());
                    };
                    deletions.push((idx, entry.clone()));
                }
                if deletions.is_empty() {
                    return Ok(PlaylistEditResult {
                        revision: Some(revision),
                        removed_count: Some(0),
                        ..PlaylistEditResult::default()
                    });
                }
                let removed = deletions.len();
                let next_rev = api
                    .remove_playlist_tracks_batch(uid, kind, revision, &deletions)
                    .await
                    .map_err(|error| error.to_string())?;
                return Ok(PlaylistEditResult {
                    revision: Some(next_rev),
                    removed_count: Some(removed),
                    ..PlaylistEditResult::default()
                });
            }
            Self::MoveTrack {
                kind,
                revision,
                from,
                to,
                track_id,
            } if kind > 0 && kind != 3 => {
                let playlist = api
                    .get_playlist(uid, kind)
                    .await
                    .map_err(|error| error.to_string())?;
                if to >= playlist.tracks.len() {
                    return Err("Некорректная позиция трека".into());
                }
                let entry = playlist.tracks.get(from).filter(|entry| {
                    playlist.revision == Some(revision)
                        && entry
                            .track
                            .as_ref()
                            .map_or(entry.id.as_str(), |track| track.id.as_str())
                            == track_id
                });
                let Some(entry) = entry else {
                    return Err("Плейлист изменился. Обновите список и повторите.".into());
                };
                api.move_playlist_track(uid, kind, revision, from, to, entry)
                    .await
                    .map(|revision| PlaylistEditResult {
                        revision: Some(revision),
                        ..PlaylistEditResult::default()
                    })
            }
            Self::Deduplicate { kind } if kind > 0 && kind != 3 => {
                let playlist = api
                    .get_playlist(uid, kind)
                    .await
                    .map_err(|error| error.to_string())?;
                let revision = playlist
                    .revision
                    .ok_or_else(|| "Сервис не вернул ревизию плейлиста".to_owned())?;
                let mut seen = HashSet::new();
                let mut duplicates = Vec::new();
                for (index, entry) in playlist.tracks.into_iter().enumerate() {
                    let tid = entry
                        .track
                        .as_ref()
                        .map_or(entry.id.as_str(), |track| track.id.as_str());
                    if !tid.is_empty() && !seen.insert(tid.to_owned()) {
                        duplicates.push((index, entry));
                    }
                }
                if duplicates.is_empty() {
                    return Ok(PlaylistEditResult {
                        revision: Some(revision),
                        removed_count: Some(0),
                        ..PlaylistEditResult::default()
                    });
                }
                let removed = duplicates.len();
                let next_rev = api
                    .remove_playlist_tracks_batch(uid, kind, revision, &duplicates)
                    .await
                    .map_err(|error| error.to_string())?;
                return Ok(PlaylistEditResult {
                    revision: Some(next_rev),
                    removed_count: Some(removed),
                    ..PlaylistEditResult::default()
                });
            }
            _ => Err(ApiError::ServerMessage(
                "Этот плейлист нельзя изменить".into(),
            )),
        }
        .map_err(|error| error.to_string())
    }
}

#[derive(Debug)]
pub enum CatalogRequest {
    Liked { autoplay: bool },
    Playlists,
    Playlist { uid: u64, kind: u64, autoplay: bool },
    Album { id: String, autoplay: bool },
    Artist { id: String, page: u32 },
    Search { query: String, page: u32 },
    Landing { force: bool },
    CollectionMedia,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistTrackList {
    revision: Option<u64>,
    total: u64,
    positions: Vec<usize>,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum CatalogSlot {
    View,
    Likes,
    Autoplay,
    Playlists,
    CollectionMedia,
    Search,
    Landing,
}

impl CatalogRequest {
    fn slot(&self) -> CatalogSlot {
        match self {
            Self::Liked { autoplay: true }
            | Self::Playlist { autoplay: true, .. }
            | Self::Album { autoplay: true, .. } => CatalogSlot::Autoplay,
            Self::Liked { autoplay: false } => CatalogSlot::Likes,
            Self::Playlists => CatalogSlot::Playlists,
            Self::CollectionMedia => CatalogSlot::CollectionMedia,
            Self::Search { .. } => CatalogSlot::Search,
            Self::Landing { .. } => CatalogSlot::Landing,
            _ => CatalogSlot::View,
        }
    }

    async fn fetch(
        self,
        api: &YandexMusicClient,
        uid: u64,
        request_id: u64,
        preview: impl Fn(EngineEvent),
    ) -> Result<EngineEvent, crate::error::ApiError> {
        let mut page = 0;
        let mut has_more = false;
        let mut playlist_view = None;
        let (source, tracks) = match self {
            Self::Liked { .. } => ("liked".to_owned(), api.get_liked_tracks().await?),
            Self::Playlists => {
                let own = async {
                    let playlists = api.get_created_playlists(uid).await?;
                    if !playlists.is_empty() {
                        preview(EngineEvent::PlaylistsPreview {
                            request_id,
                            playlists: playlists.clone(),
                        });
                    }
                    Ok::<_, ApiError>(playlists)
                };
                let (own, liked) = tokio::join!(own, api.get_liked_playlists(uid));
                return Ok(EngineEvent::PlaylistsLoaded {
                    request_id,
                    playlists: own?,
                    liked_playlists: liked?,
                });
            }
            Self::Playlist { uid, kind, .. } => {
                let playlist = api.get_playlist(uid, kind).await?;
                let total = playlist.track_count.unwrap_or(playlist.tracks.len() as u64);
                let (positions, tracks) = playlist
                    .tracks
                    .into_iter()
                    .enumerate()
                    .filter_map(|(index, entry)| Some((index, entry.track?)))
                    .unzip();
                playlist_view = Some(PlaylistTrackList {
                    revision: playlist.revision,
                    total,
                    positions,
                });
                (format!("playlist:{uid}:{kind}"), tracks)
            }
            Self::Album { id, .. } => {
                let album = api.get_album_with_tracks(&id).await?;
                (
                    format!("album:{id}"),
                    album.volumes.into_iter().flatten().collect(),
                )
            }
            Self::Artist {
                id,
                page: requested_page,
            } => {
                page = requested_page;
                let response = api.get_artist_tracks(&id, page).await?;
                has_more = !response.tracks.is_empty()
                    && response
                        .pager
                        .and_then(|pager| {
                            Some(
                                pager.page.unwrap_or(page).saturating_add(1).saturating_mul(
                                    pager.per_page.filter(|&size| size > 0).unwrap_or(50),
                                ) < pager.total?,
                            )
                        })
                        .unwrap_or(response.tracks.len() >= 50);
                (format!("artist:{id}"), response.tracks)
            }
            Self::Search { query, page } => {
                let results = if query.trim().is_empty() {
                    SearchResults::default()
                } else {
                    api.search_all(query.trim(), page).await?
                };
                return Ok(EngineEvent::SearchResults {
                    request_id,
                    page,
                    results,
                });
            }
            Self::Landing { .. } => {
                return Ok(EngineEvent::LandingLoaded {
                    request_id,
                    feed: api
                        .get_landing_feed_with_preview(|feed| {
                            preview(EngineEvent::LandingPreview { request_id, feed });
                        })
                        .await?,
                });
            }
            Self::CollectionMedia => {
                let (artists_res, albums_res) =
                    tokio::join!(api.get_liked_artists(uid), api.get_liked_albums(uid));
                let artists = match artists_res {
                    Ok(artists) => artists,
                    Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                    Err(err) => {
                        if albums_res.is_err() {
                            return Err(err);
                        }
                        warn!("не удалось загрузить любимых исполнителей: {err}");
                        Vec::new()
                    }
                };
                let (albums, upcoming_albums) = match albums_res {
                    Ok(liked) => (liked.albums, liked.upcoming_albums),
                    Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                    Err(err) => {
                        warn!("не удалось загрузить любимые альбомы: {err}");
                        (Vec::new(), Vec::new())
                    }
                };
                return Ok(EngineEvent::CollectionMediaLoaded {
                    request_id,
                    artists,
                    albums,
                    upcoming_albums,
                });
            }
        };
        Ok(EngineEvent::ViewTracksLoaded {
            request_id,
            source,
            tracks,
            page,
            has_more,
            playlist: playlist_view,
        })
    }
}

struct CatalogJob {
    request_id: u64,
    task: JoinHandle<()>,
    event: Option<EngineEvent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaybackPhase {
    Idle,
    Loading,
    Playing,
    Paused,
    WaitingForWave,
    Error,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniPlaybackSnapshot {
    pub track: Option<Track>,
    pub position_ms: u64,
    pub phase: PlaybackPhase,
    pub track_liked: bool,
    pub volume: f32,
    pub speed: f32,
    pub pitch_semitones: f32,
    pub current_index: Option<usize>,
    pub upcoming: Vec<Track>,
}

/// События состояния для UI.
#[derive(Debug, Clone)]
pub enum EngineEvent {
    Authorized {
        account: AccountAbout,
        offline: bool,
    },
    SignedOut,
    SettingsUpdated(AppSettings),
    AudioCacheStatus(AudioCacheStatus),
    OfflineDownloadProgress {
        uid: u64,
        track_id: String,
        stage: &'static str,
    },
    DiscordStatus(DiscordStatus),
    WaveSpectrum(crate::player::dsp::WaveSpectrum),
    WaveState {
        active: bool,
        filters: WaveFilters,
        station: Option<WaveStation>,
        request_id: Option<u64>,
    },
    QueueUpdated {
        tracks: Vec<Track>,
        current_index: Option<usize>,
        next_track: Option<Track>,
        revision: u64,
    },
    ViewTracksLoaded {
        request_id: u64,
        source: String,
        tracks: Vec<Track>,
        page: u32,
        has_more: bool,
        playlist: Option<PlaylistTrackList>,
    },
    PlaylistsLoaded {
        request_id: u64,
        playlists: Vec<Playlist>,
        liked_playlists: Vec<Playlist>,
    },
    PlaylistsPreview {
        request_id: u64,
        playlists: Vec<Playlist>,
    },
    CollectionMediaLoaded {
        request_id: u64,
        artists: Vec<SearchArtist>,
        albums: Vec<Album>,
        upcoming_albums: Vec<Album>,
    },
    SearchResults {
        request_id: u64,
        page: u32,
        results: SearchResults,
    },
    LandingLoaded {
        request_id: u64,
        feed: LandingFeed,
    },
    LandingPreview {
        request_id: u64,
        feed: LandingFeed,
    },
    RequestFailed {
        request_id: u64,
        message: String,
    },
    TrackLikeUpdated {
        track_id: String,
        liked: bool,
    },
    PlaylistTracksChanged {
        uid: u64,
        kind: u64,
    },
    LyricsLoaded {
        track_id: String,
        lyrics: Option<String>,
        parsed: Option<ParsedLyrics>,
        plus_required: bool,
    },
    PlaybackState {
        track: Option<Track>,
        track_liked: bool,
        next_track: Option<Track>,
        position: Duration,
        phase: PlaybackPhase,
        play_when_ready: bool,
    },
    StreamFormat(StreamFormat),
    PlaybackPosition(Duration),
    AbLoopUpdated {
        start_ms: Option<u64>,
        end_ms: Option<u64>,
    },
    PlaybackOptions {
        repeat: RepeatMode,
        shuffle: bool,
    },
    LocalFilesUpdated(Vec<Track>),
    Info(String),
    Error(String),
}

enum InternalMsg {
    OfflinePlaylistReady {
        owner: u64,
        kind: u64,
        uid: u64,
        job_id: u64,
        result: Result<(Playlist, Option<Vec<u8>>), String>,
        reply: OfflineReply,
    },
    OfflineDownloadReady {
        uid: u64,
        track_id: String,
        job_id: u64,
        result: Result<OfflineDownload, String>,
        reply: OfflineDownloadReply,
    },
    CatalogReady {
        slot: CatalogSlot,
        request_id: u64,
        event: EngineEvent,
    },
    CatalogPreview {
        slot: CatalogSlot,
        request_id: u64,
        event: EngineEvent,
    },
    PlaylistChanged {
        account_generation: u64,
        uid: u64,
        kind: u64,
        result: Result<(), String>,
    },
    LocalFilesProbed {
        entries: Vec<LocalFileEntry>,
        first_error: Option<String>,
        reply: oneshot::Sender<Result<Vec<Track>, String>>,
    },
    DislikeSaved {
        account_generation: u64,
        track_id: String,
        result: Result<(), String>,
    },
    TrackLikeToggled {
        account_generation: u64,
        track_id: String,
        liked: bool,
        result: Result<(), String>,
    },
    AudioFetched {
        seq: u64,
        cache_generation: u64,
        track: Track,
        audio: TrackAudio,
        streamed: bool,
    },
    FlacBuffered {
        seq: u64,
        track_id: String,
        buffer: Arc<FlacBuffer>,
    },
    PrefetchReady {
        cache_generation: u64,
        track: Track,
        audio: Option<TrackAudio>,
    },
    WaveSettingsWritten {
        filters: WaveFilters,
        account_generation: u64,
    },
    WaveStarted {
        request: u64,
        station: Option<WaveStation>,
        result: Result<RotorTracksResponse, String>,
    },
    WaveBatchReady {
        session: WaveSession,
        result: Result<RotorTracksResponse, String>,
    },
    WebWaveSkip {
        seq: u64,
        result: Result<(), ApiError>,
    },
    FetchFailed {
        seq: u64,
        track_id: String,
        error: String,
    },
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct WaveSession {
    generation: u64,
    batch_id: Option<String>,
    radio_session_id: Option<String>,
}

struct PreloadedNext {
    playback_id: u64,
    track: Track,
    format: StreamFormat,
    pending_disk_record: Option<TrackAudio>,
}

#[derive(Clone)]
struct TrackAudio {
    bytes: Arc<[u8]>,
    disk_key: AudioCacheKey,
    disk_generation: u64,
    origin: AudioOrigin,
    format: StreamFormat,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum AudioOrigin {
    Web,
    Offline,
    DiskCache,
    Other,
}

struct OfflineDownload {
    track: Track,
    audio: Arc<[u8]>,
    cover: Option<Vec<u8>>,
    quality: AudioQuality,
}

type OfflineReply = oneshot::Sender<Result<OfflineLibrary, String>>;
type OfflineDownloadReply = oneshot::Sender<Result<(), String>>;

#[derive(Default)]
struct PendingSessionWrite {
    full: Option<PlayerSession>,
    position: Option<PlayerPosition>,
    clear: bool,
    waiters: Vec<oneshot::Sender<()>>,
}

#[derive(Clone)]
struct SessionWriter {
    pending: Arc<std::sync::Mutex<PendingSessionWrite>>,
    notify: Arc<Notify>,
    session_path: Option<PathBuf>,
}

impl SessionWriter {
    fn spawn() -> (Self, JoinHandle<()>) {
        Self::spawn_with_path(None)
    }

    fn spawn_with_path(session_path: Option<PathBuf>) -> (Self, JoinHandle<()>) {
        let writer = Self {
            pending: Arc::new(std::sync::Mutex::new(PendingSessionWrite::default())),
            notify: Arc::new(Notify::new()),
            session_path,
        };
        let worker = writer.clone();
        let task = tokio::spawn(async move {
            worker.run().await;
        });
        (writer, task)
    }

    fn schedule_full(&self, session: PlayerSession) {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        pending.clear = false;
        pending.position = None;
        pending.full = Some(session);
        self.notify.notify_one();
    }

    fn schedule_position(&self, position: PlayerPosition) {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(full) = pending.full.as_mut()
            && full.uid == position.uid
            && full.epoch == position.epoch
        {
            full.position_ms = position.position_ms;
        } else {
            pending.clear = false;
            pending.position = Some(position);
        }
        self.notify.notify_one();
    }

    fn schedule_clear(&self) {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        pending.full = None;
        pending.position = None;
        pending.clear = true;
        self.notify.notify_one();
    }

    async fn flush(&self) {
        let (tx, rx) = oneshot::channel();
        {
            let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
            pending.waiters.push(tx);
        }
        self.notify.notify_one();
        let _ = rx.await;
    }

    async fn run(&self) {
        loop {
            self.notify.notified().await;
            loop {
                let (full, position, clear, waiters) = {
                    let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
                    let has_work =
                        pending.full.is_some() || pending.position.is_some() || pending.clear;
                    let waiters = if has_work {
                        Vec::new()
                    } else {
                        std::mem::take(&mut pending.waiters)
                    };
                    (
                        pending.full.take(),
                        pending.position.take(),
                        std::mem::take(&mut pending.clear),
                        waiters,
                    )
                };
                if clear {
                    let path = self.session_path.clone();
                    let _ = tokio::task::spawn_blocking(move || match path {
                        Some(path) => PlayerSession::clear_at(&path),
                        None => PlayerSession::clear(),
                    })
                    .await;
                } else if let Some(session) = full {
                    let path = self.session_path.clone();
                    if let Err(error) = tokio::task::spawn_blocking(move || match path {
                        Some(path) => session.save_to(&path),
                        None => session.save(),
                    })
                    .await
                    .unwrap_or_else(|e| Err(std::io::Error::other(e.to_string())))
                    {
                        warn!("не удалось сохранить сессию плеера: {error}");
                    }
                } else if let Some(pos) = position {
                    let path = self
                        .session_path
                        .as_ref()
                        .map(|session_path| PlayerPosition::path_for_session(session_path));
                    if let Err(error) = tokio::task::spawn_blocking(move || match path {
                        Some(path) => pos.save_to(&path),
                        None => pos.save(),
                    })
                    .await
                    .unwrap_or_else(|e| Err(std::io::Error::other(e.to_string())))
                    {
                        warn!("не удалось сохранить позицию сессии: {error}");
                    }
                } else {
                    for waiter in waiters {
                        let _ = waiter.send(());
                    }
                    break;
                }
            }
        }
    }
}

async fn download_track(
    api: &YandexMusicClient,
    track: &Track,
    quality: AudioQuality,
) -> Result<(Arc<[u8]>, StreamFormat), crate::error::ApiError> {
    let stream = api.get_stream_info(&track.id, quality).await?;
    let bytes: Arc<[u8]> = api.download_audio_stream(&stream).await?.into();
    let format = detect_stream_format(
        &track.id,
        &bytes,
        Some(&stream.codec),
        stream.bitrate_kbps,
        track.duration_ms,
    );
    Ok((bytes, format))
}

async fn fetch_offline_download(
    api: &YandexMusicClient,
    uid: u64,
    id: &str,
    quality: AudioQuality,
    disk_cache: &DiskAudioCache,
    progress: impl Fn(&'static str),
) -> Result<OfflineDownload, String> {
    let account = api
        .verify_token()
        .await
        .map_err(|error| format!("Не удалось проверить подписку Яндекс Плюс: {error}"))?;
    if account.uid != uid || !account.has_plus {
        return Err(PLUS_REQUIRED.into());
    }

    let track = api
        .get_tracks_meta(&[id.to_owned()])
        .await
        .map_err(|error| error.to_string())?
        .into_iter()
        .find(|track| track.id == id && track.available != Some(false))
        .ok_or_else(|| "Трек недоступен для скачивания".to_owned())?;
    progress("downloading");
    let audio = async {
        let cached = disk_cache
            .read(AudioCacheKey::new(uid, id, quality))
            .await
            .inspect_err(|error| warn!("не удалось прочитать кэш аудио: {error}"))
            .ok()
            .flatten();
        if let Some(bytes) = cached
            && is_full_track(&track, bytes.clone())
        {
            return Ok::<_, String>(bytes);
        }
        let stream = api
            .get_stream_info(id, quality)
            .await
            .map_err(|error| error.to_string())?;
        if stream.quality.to_ascii_lowercase().contains("preview") {
            return Err("Для скачивания нужна полная версия трека".into());
        }
        let bytes: Arc<[u8]> = api
            .download_audio_stream(&stream)
            .await
            .map_err(|error| error.to_string())?
            .into();
        if !is_full_track(&track, bytes.clone()) {
            return Err("Не удалось прочитать скачанный аудиофайл".into());
        }
        Ok(bytes)
    };
    let (audio, cover) = tokio::join!(audio, api.download_offline_cover(&track));
    Ok(OfflineDownload {
        track,
        audio: audio?,
        cover,
        quality,
    })
}

fn is_full_track(track: &Track, bytes: Arc<[u8]>) -> bool {
    use rodio::Source;
    crate::player::decode_track(bytes).is_ok_and(|decoder| {
        track
            .duration_ms
            .zip(decoder.total_duration())
            .is_none_or(|(expected, actual)| actual.as_millis() + 2_000 >= u128::from(expected))
    })
}

#[derive(Default)]
struct AudioBytesCache {
    map: HashMap<String, Arc<[u8]>>,
    order: VecDeque<String>,
    in_flight: HashMap<String, JoinHandle<()>>,
}

impl AudioBytesCache {
    fn get(&mut self, track_id: &str) -> Option<Arc<[u8]>> {
        let bytes = self.map.get(track_id)?.clone();
        self.touch(track_id);
        Some(bytes)
    }

    fn insert(&mut self, track_id: String, bytes: Arc<[u8]>) {
        if let Some(task) = self.in_flight.remove(&track_id) {
            task.abort();
        }
        if self.map.contains_key(&track_id) {
            self.map.insert(track_id.clone(), bytes);
            self.touch(&track_id);
            return;
        }
        while self.order.len() >= AUDIO_CACHE_CAPACITY {
            if let Some(evicted) = self.order.pop_front() {
                self.map.remove(&evicted);
            }
        }
        self.order.push_back(track_id.clone());
        self.map.insert(track_id, bytes);
    }

    fn touch(&mut self, track_id: &str) {
        if let Some(pos) = self.order.iter().position(|id| id == track_id) {
            self.order.remove(pos);
        }
        self.order.push_back(track_id.to_owned());
    }

    fn remove(&mut self, track_id: &str) {
        self.map.remove(track_id);
        self.order.retain(|id| id != track_id);
    }

    fn clear(&mut self) {
        self.map.clear();
        self.order.clear();
        for task in self.in_flight.drain().map(|(_, task)| task) {
            task.abort();
        }
    }
}

#[derive(Clone)]
pub struct EngineHandle {
    cmd_tx: mpsc::Sender<AppCommand>,
    ui_tx: broadcast::Sender<EngineEvent>,
    stopped: watch::Receiver<()>,
}

impl EngineHandle {
    pub async fn send(
        &self,
        cmd: AppCommand,
    ) -> Result<(), Box<mpsc::error::SendError<AppCommand>>> {
        self.cmd_tx.send(cmd).await.map_err(Box::new)
    }

    pub fn try_send(
        &self,
        cmd: AppCommand,
    ) -> Result<(), Box<mpsc::error::TrySendError<AppCommand>>> {
        self.cmd_tx.try_send(cmd).map_err(Box::new)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<EngineEvent> {
        self.ui_tx.subscribe()
    }

    pub async fn shutdown(&self) {
        let mut stopped = self.stopped.clone();
        let _ = self.send(AppCommand::Shutdown).await;
        let _ = stopped.changed().await;
    }
}

/// Запускает оркестратор приложения.
pub fn spawn_engine(settings: AppSettings) -> Result<EngineHandle, YmError> {
    let effective_discord_id = settings.effective_discord_client_id();

    let (cmd_tx, cmd_rx) = mpsc::channel::<AppCommand>(64);
    let (ui_tx, _) = broadcast::channel::<EngineEvent>(128);
    let (audio, audio_evt_rx) = AudioHandle::spawn(
        settings.equalizer.clone(),
        settings.volume,
        settings.playback_speed,
        settings.audio_output_device.clone(),
    )?;
    let _ = audio.send(AudioCommand::SetCrossfade(Duration::from_secs(u64::from(
        settings.crossfade_secs,
    ))));
    let _ = audio.send(AudioCommand::SetPitch(settings.pitch_semitones));
    let _ = audio.send(AudioCommand::SetSkipSilence(settings.skip_silence));
    let discord = DiscordRpcHandle::spawn(
        DiscordConfig {
            client_id: effective_discord_id,
            fallback_large_image: None,
            play_icon_key: None,
            pause_icon_key: None,
        },
        settings.discord_preferences.enabled,
    );

    let disk_cache = DiskAudioCache::new(AppSettings::audio_cache_dir(), 0);
    let (session_writer, session_writer_task) = SessionWriter::spawn();
    let initial_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(1, |d| (d.as_nanos() as u64) | 1);
    let mut engine = AppEngine {
        api: None,
        account: None,
        offline_mode: false,
        uid: None,
        token_store: TokenStore::default(),
        offline: OfflineStore::open(settings.offline_dir()),
        local_files: LocalLibraryStore::load(AppSettings::local_files_path()),
        scrobble_http: scrobbler::build_http_client(),
        scrobble_track_id: None,
        scrobble_started_at: 0,
        scrobble_accumulated: Duration::ZERO,
        scrobble_last_tick_at: None,
        scrobble_submitted: false,
        settings,
        queue: PlayQueue::default(),
        queue_revision: 0,
        audio,
        discord,
        ui_tx: ui_tx.clone(),
        phase: PlaybackPhase::Idle,
        play_when_ready: true,
        restoring_track: false,
        resume_point: None,
        session_dirty: false,
        position_dirty: false,
        session_epoch: initial_epoch,
        session_writer,
        session_writer_task,
        audio_load_sent: false,
        track_started: false,
        position: Duration::ZERO,
        active_fetch_seq: 0,
        next_playback_seq: 0,
        active_fetch_task: None,
        preloaded: None,
        preloading_track_id: None,
        next_prefetch_at: None,
        cache: AudioBytesCache::default(),
        cache_generation: 0,
        disk_cache,
        offline_jobs: HashMap::new(),
        offline_playlist_job: None,
        offline_job_id: 0,
        pending_disk_record: None,
        buffered_audio: None,
        buffered_flac_active: false,
        buffered_flac_failed: false,
        load_started_at: None,
        current_stream_format: None,
        liked_track_ids: HashSet::new(),
        catalog: HashMap::new(),
        landing_cache: None,
        account_generation: 0,
        playlist_write: Arc::new(tokio::sync::Mutex::new(())),
        wave_active: false,
        wave_reactivity_visible: false,
        wave_reactivity_revision: 0,
        wave_filters: crate::api::models::WaveFilters::default(),
        wave_station: None,
        wave_session: WaveSession::default(),
        wave_cursor: None,
        wave_track_batches: HashMap::new(),
        wave_start_request: Arc::new(AtomicU64::new(0)),
        wave_start_task: None,
        wave_settings_write: None,
        wave_settings_request_id: None,
        web_skip_pending: None,
        wave_refill_task: None,
        ab_loop: (None, None),
        ab_loop_track_id: None,
        last_ab_seek_at: None,
    };

    let (stopped_tx, stopped) = watch::channel(());
    tokio::spawn(async move {
        engine.run(cmd_rx, audio_evt_rx).await;
        drop(stopped_tx);
    });

    Ok(EngineHandle {
        cmd_tx,
        ui_tx,
        stopped,
    })
}

struct AppEngine {
    api: Option<Arc<YandexMusicClient>>,
    account: Option<AccountAbout>,
    offline_mode: bool,
    uid: Option<u64>,
    token_store: TokenStore,
    settings: AppSettings,
    queue: PlayQueue,
    queue_revision: u64,
    audio: AudioHandle,
    discord: DiscordRpcHandle,
    ui_tx: broadcast::Sender<EngineEvent>,
    phase: PlaybackPhase,
    play_when_ready: bool,
    restoring_track: bool,
    resume_point: Option<(usize, Duration)>,
    session_dirty: bool,
    position_dirty: bool,
    session_epoch: u64,
    session_writer: SessionWriter,
    session_writer_task: JoinHandle<()>,
    audio_load_sent: bool,
    track_started: bool,
    position: Duration,
    active_fetch_seq: u64,
    next_playback_seq: u64,
    active_fetch_task: Option<JoinHandle<()>>,
    preloaded: Option<PreloadedNext>,
    preloading_track_id: Option<String>,
    next_prefetch_at: Option<tokio::time::Instant>,
    cache: AudioBytesCache,
    cache_generation: u64,
    disk_cache: DiskAudioCache,
    offline: OfflineStore,
    local_files: LocalLibraryStore,
    scrobble_http: reqwest::Client,
    scrobble_track_id: Option<String>,
    scrobble_started_at: u64,
    scrobble_accumulated: Duration,
    scrobble_last_tick_at: Option<Instant>,
    scrobble_submitted: bool,
    offline_jobs: HashMap<String, (u64, JoinHandle<()>)>,
    offline_playlist_job: Option<(u64, JoinHandle<()>)>,
    offline_job_id: u64,
    pending_disk_record: Option<TrackAudio>,
    buffered_audio: Option<TrackAudio>,
    buffered_flac_active: bool,
    buffered_flac_failed: bool,
    load_started_at: Option<Instant>,
    current_stream_format: Option<StreamFormat>,
    liked_track_ids: HashSet<String>,
    catalog: HashMap<CatalogSlot, CatalogJob>,
    landing_cache: Option<(Instant, LandingFeed)>,
    account_generation: u64,
    playlist_write: Arc<tokio::sync::Mutex<()>>,
    wave_active: bool,
    wave_reactivity_visible: bool,
    wave_reactivity_revision: u64,
    wave_filters: WaveFilters,
    wave_station: Option<WaveStation>,
    wave_session: WaveSession,
    wave_cursor: Option<String>,
    wave_track_batches: HashMap<String, String>,
    wave_start_request: Arc<AtomicU64>,
    wave_start_task: Option<JoinHandle<()>>,
    wave_settings_write: Option<JoinHandle<()>>,
    wave_settings_request_id: Option<u64>,
    web_skip_pending: Option<u64>,
    wave_refill_task: Option<JoinHandle<()>>,
    ab_loop: (Option<u64>, Option<u64>),
    ab_loop_track_id: Option<String>,
    last_ab_seek_at: Option<Instant>,
}

impl AppEngine {
    async fn run(
        &mut self,
        mut cmd_rx: mpsc::Receiver<AppCommand>,
        mut audio_evt_rx: mpsc::Receiver<PlayerEvent>,
    ) {
        let (internal_tx, mut internal_rx) = mpsc::channel::<InternalMsg>(32);
        let mut discord_status_rx = self.discord.subscribe_status();
        let mut disk_status_rx = self.disk_cache.subscribe();

        let stale_local = self.local_files.stale_paths();
        if !stale_local.is_empty() {
            let tx = internal_tx.clone();
            let covers_dir = AppSettings::local_covers_dir();
            tokio::spawn(async move {
                let entries = tokio::task::spawn_blocking(move || {
                    stale_local
                        .into_iter()
                        .filter_map(|path| probe_local_audio(&path, covers_dir.as_deref()).ok())
                        .collect::<Vec<_>>()
                })
                .await
                .unwrap_or_default();
                if !entries.is_empty() {
                    let (reply, _) = oneshot::channel();
                    let _ = tx
                        .send(InternalMsg::LocalFilesProbed {
                            entries,
                            first_error: None,
                            reply,
                        })
                        .await;
                }
            });
        }

        if let Ok(token) = self.token_store.load_token() {
            self.handle_sign_in(token, false, &internal_tx).await;
        }

        let mut spectrum_tick = tokio::time::interval(Duration::from_micros(
            1_000_000 / crate::player::dsp::SPECTRUM_FPS,
        ));
        spectrum_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut measuring_spectrum = false;
        let session_interval = Duration::from_secs(5);
        let mut session_tick = tokio::time::interval_at(
            tokio::time::Instant::now() + session_interval,
            session_interval,
        );
        session_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            let should_measure =
                self.wave_reactivity_visible && self.phase == PlaybackPhase::Playing;
            if should_measure != measuring_spectrum {
                measuring_spectrum = should_measure;
                self.audio.set_spectrum_enabled(measuring_spectrum);
                if measuring_spectrum {
                    spectrum_tick.reset();
                }
            }

            tokio::select! {
                _ = session_tick.tick() => self.save_session(),
                _ = async {
                    match self.next_prefetch_at {
                        Some(deadline) => tokio::time::sleep_until(deadline).await,
                        None => std::future::pending::<()>().await,
                    }
                }, if self.next_prefetch_at.is_some() => {
                    self.next_prefetch_at = None;
                    self.maybe_prefetch_next(&internal_tx);
                }
                _ = spectrum_tick.tick(), if measuring_spectrum => {
                    let _ = self.ui_tx.send(EngineEvent::WaveSpectrum(self.audio.wave_spectrum()));
                }
                Some(cmd) = cmd_rx.recv() => {
                    if !self.handle_app_command(cmd, &internal_tx).await {
                        break;
                    }
                }
                Some(evt) = audio_evt_rx.recv() => {
                    self.handle_player_event(evt, &internal_tx);
                }
                Some(msg) = internal_rx.recv() => {
                    self.handle_internal_msg(msg, &internal_tx).await;
                }
                Ok(()) = discord_status_rx.changed() => {
                    let status = discord_status_rx.borrow().clone();
                    let _ = self.ui_tx.send(EngineEvent::DiscordStatus(status));
                }
                Ok(()) = disk_status_rx.changed() => {
                    let status = *disk_status_rx.borrow_and_update();
                    let _ = self.ui_tx.send(EngineEvent::AudioCacheStatus(status));
                }
                else => break,
            }
        }

        self.flush_session().await;
        self.session_writer_task.abort();
        if let Some(task) = self.active_fetch_task.take() {
            task.abort();
        }
        self.clear_catalog();
        self.cancel_offline_jobs(None);
        self.cancel_wave_start();
        self.cancel_wave_refill();
        self.audio.set_spectrum_enabled(false);
        let _ = self.audio.send(AudioCommand::Shutdown);
        self.discord.shutdown().await;
        info!("движок ym-core остановлен");
    }

    async fn handle_app_command(
        &mut self,
        cmd: AppCommand,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) -> bool {
        match cmd {
            AppCommand::SignInWithToken {
                token,
                save_to_keyring,
            } => {
                self.handle_sign_in(token, save_to_keyring, internal_tx)
                    .await;
            }
            AppCommand::SignOut => {
                if let Some(task) = self.active_fetch_task.take() {
                    task.abort();
                }
                self.account_generation = self.account_generation.wrapping_add(1);
                self.clear_catalog();
                self.cancel_offline_jobs(None);
                if let Err(error) = self.disk_cache.suspend().await {
                    warn!("не удалось отключить аудиокэш: {error}");
                }
                self.api = None;
                self.account = None;
                self.offline_mode = false;
                self.uid = None;
                self.wave_filters = WaveFilters::default();
                self.set_wave_active(false);
                self.clear_cache();
                self.clear_preload();
                self.queue = PlayQueue::default();
                self.liked_track_ids.clear();
                self.current_stream_format = None;
                self.resume_point = None;
                self.session_dirty = false;
                self.position_dirty = false;
                self.session_epoch = self.session_epoch.wrapping_add(1).max(1);
                self.session_writer.schedule_clear();
                self.stop_playback(PlaybackPhase::Idle);
                if let Err(error) = self.offline.forget_account(None) {
                    warn!("не удалось удалить профиль для офлайн-входа: {error}");
                }
                if let Err(err) = self.token_store.clear_token() {
                    warn!("не удалось удалить токен из keyring: {err}");
                }
                let _ = self.ui_tx.send(EngineEvent::SignedOut);
            }
            AppCommand::Catalog {
                request_id,
                request,
            } => {
                self.start_catalog_request(request_id, request, internal_tx);
            }
            AppCommand::SetWaveReactivity { visible, revision } => {
                if revision >= self.wave_reactivity_revision {
                    self.wave_reactivity_revision = revision;
                    self.wave_reactivity_visible = visible;
                }
            }
            AppCommand::StartMyWave => {
                if self.wave_settings_request_id.is_none() {
                    self.start_wave_request(None, None, internal_tx);
                }
            }
            AppCommand::StartPinnedWave {
                station,
                request_id,
            } => {
                let settings = station.filters.clone().map(|filters| (filters, request_id));
                self.start_wave_request(settings, Some((station, request_id)), internal_tx);
            }
            AppCommand::SetWaveSettings {
                filters,
                request_id,
            } => {
                self.start_wave_request(Some((filters, request_id)), None, internal_tx);
            }
            AppCommand::PlayTracks {
                tracks,
                start_index,
            } => {
                self.cancel_catalog_request(CatalogSlot::Autoplay);
                self.set_wave_active(false);
                let idx = (start_index < tracks.len()).then_some(start_index);
                self.resume_point = None;
                self.mark_session_dirty();
                self.queue.set_tracks(tracks, idx);
                if idx.is_some() {
                    self.start_current_track_with_fade(
                        internal_tx,
                        Duration::ZERO,
                        false,
                        Duration::from_millis(250),
                    );
                } else {
                    self.emit_queue();
                    self.stop_playback(PlaybackPhase::Idle);
                }
            }
            AppCommand::EnqueueNext(track) => {
                self.queue.insert_next(track.clone());
                self.mark_session_dirty();
                self.emit_queue();
                self.emit_playback();
                self.refresh_preload(internal_tx);
                let _ = self.ui_tx.send(EngineEvent::Info(format!(
                    "Добавлено в очередь: {}",
                    track.title
                )));
            }
            AppCommand::EnqueueNextMany(tracks) => {
                let count = tracks.len();
                if count > 0 {
                    for track in tracks.into_iter().rev() {
                        self.queue.insert_next(track);
                    }
                    self.mark_session_dirty();
                    self.emit_queue();
                    self.emit_playback();
                    self.refresh_preload(internal_tx);
                    let _ = self
                        .ui_tx
                        .send(EngineEvent::Info(format!("Добавлено в очередь: {count}")));
                }
            }
            AppCommand::EditQueue { revision, edit } => {
                if revision != self.queue_revision {
                    self.emit_err("Очередь уже изменилась. Повторите действие.");
                    return true;
                }
                self.edit_queue(edit, internal_tx);
            }
            AppCommand::PlayAt(index) => {
                self.cancel_catalog_request(CatalogSlot::Autoplay);
                if self.queue.select(index).is_some() {
                    self.start_current_track_with_fade(
                        internal_tx,
                        Duration::ZERO,
                        false,
                        Duration::from_millis(250),
                    );
                }
            }
            AppCommand::Play => self.set_playing(true, internal_tx),
            AppCommand::Pause => self.set_playing(false, internal_tx),
            AppCommand::TogglePause => {
                let playing = self.play_when_ready
                    && matches!(
                        self.phase,
                        PlaybackPhase::Loading | PlaybackPhase::Playing | PlaybackPhase::Paused
                    );
                self.set_playing(!playing, internal_tx);
            }
            AppCommand::Next => {
                self.cancel_catalog_request(CatalogSlot::Autoplay);
                if self.is_web_free_mode()
                    && self.wave_active
                    && self.begin_web_wave_skip(internal_tx)
                {
                    return true;
                }
                if matches!(self.phase, PlaybackPhase::Playing | PlaybackPhase::Paused)
                    && let Some(track) = self.queue.current().cloned()
                {
                    self.send_track_feedback("skip", &track, Some(self.position.as_secs_f64()));
                }
                self.play_when_ready = true;
                self.advance(false, internal_tx);
            }
            AppCommand::DislikeTrack { track_id } => {
                let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
                    self.emit_err("Аккаунт не авторизован");
                    return true;
                };
                let Some(track) = self.queue.current().filter(|track| track.id == track_id) else {
                    return true;
                };
                if !matches!(self.phase, PlaybackPhase::Playing | PlaybackPhase::Paused) {
                    return true;
                }
                self.send_track_feedback("dislike", track, Some(self.position.as_secs_f64()));
                let tx = internal_tx.clone();
                let account_generation = self.account_generation;
                tokio::spawn(async move {
                    let result = match api.dislike_track(uid, &track_id).await {
                        Ok(true) => Ok(()),
                        Ok(false) => Err("Не удалось поставить дизлайк".into()),
                        Err(err) => Err(err.to_string()),
                    };
                    let _ = tx
                        .send(InternalMsg::DislikeSaved {
                            account_generation,
                            track_id,
                            result,
                        })
                        .await;
                });
                self.cancel_catalog_request(CatalogSlot::Autoplay);
                if self.is_web_free_mode()
                    && self.wave_active
                    && self.begin_web_wave_skip(internal_tx)
                {
                    return true;
                }
                if !self.wave_active
                    && self.queue.tracks().len() == 1
                    && self.queue.repeat() == RepeatMode::All
                {
                    self.stop_playback(PlaybackPhase::Idle);
                } else {
                    self.play_when_ready = true;
                    self.advance(false, internal_tx);
                }
            }
            AppCommand::Prev => {
                self.cancel_catalog_request(CatalogSlot::Autoplay);
                if self.queue.prev(self.wave_active).is_some() {
                    self.start_current_track_with_fade(
                        internal_tx,
                        Duration::ZERO,
                        false,
                        Duration::from_millis(250),
                    );
                }
            }
            AppCommand::Seek(pos) => self.seek(pos),
            AppCommand::SeekBy(delta_sec) => {
                let delta = Duration::from_secs(delta_sec.unsigned_abs());
                let target = if delta_sec >= 0 {
                    self.position.saturating_add(delta)
                } else {
                    self.position.saturating_sub(delta)
                };
                self.seek(target);
            }
            AppCommand::SetVolume(vol) => {
                self.settings.volume = vol.clamp(0.0, 2.0);
                self.settings.save();
                if let Err(err) = self
                    .audio
                    .send(AudioCommand::SetVolume(self.settings.volume))
                {
                    self.emit_err(err.to_string());
                }
            }
            AppCommand::SetRepeat(mode) => {
                self.queue.set_repeat(mode);
                self.mark_session_dirty();
                self.emit_playback_options();
                self.emit_queue();
                self.emit_playback();
                self.refresh_preload(internal_tx);
            }
            AppCommand::ToggleShuffle => {
                if !self.wave_active {
                    self.queue.toggle_shuffle();
                    self.mark_session_dirty();
                    self.emit_queue();
                    self.emit_playback();
                    self.refresh_preload(internal_tx);
                }
                self.emit_playback_options();
            }
            AppCommand::SetEqualizer(eq) => {
                self.settings.equalizer = eq.clone();
                self.settings.save();
                self.audio.update_dsp(eq);
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetCrossfadeSecs(secs) => {
                let normalized = crate::settings::normalize_crossfade_secs(secs);
                self.settings.crossfade_secs = normalized;
                self.settings.save();
                let _ = self
                    .audio
                    .send(AudioCommand::SetCrossfade(Duration::from_secs(u64::from(
                        normalized,
                    ))));
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::ListAudioDevices(reply) => {
                tokio::spawn(async move {
                    let list = tokio::task::spawn_blocking(list_output_devices)
                        .await
                        .unwrap_or_default();
                    let _ = reply.send(list);
                });
            }
            AppCommand::SetAudioDevice(device_name) => {
                let normalized = device_name
                    .map(|name| name.trim().to_owned())
                    .filter(|name| !name.is_empty());
                self.settings.audio_output_device = normalized.clone();
                let key = normalized.as_deref().unwrap_or("default");
                if let Some(preset_name) = self.settings.device_eq_presets.get(key).cloned() {
                    if let Some(bands) = find_builtin_eq_preset(&preset_name) {
                        self.settings.equalizer.preset_name = preset_name;
                        self.settings.equalizer.bands_db = bands;
                        self.settings.equalizer.enabled = true;
                        self.audio.update_dsp(self.settings.equalizer.clone());
                    } else if let Some(custom) = self
                        .settings
                        .custom_eq_presets
                        .iter()
                        .find(|p| p.name.eq_ignore_ascii_case(&preset_name))
                        .cloned()
                    {
                        self.settings.equalizer.preset_name = custom.name;
                        self.settings.equalizer.preamp_db = custom.preamp_db;
                        self.settings.equalizer.bands_db = custom.bands_db;
                        self.settings.equalizer.enabled = true;
                        self.audio.update_dsp(self.settings.equalizer.clone());
                    }
                }
                self.settings.save();
                if let Err(err) = self.audio.send(AudioCommand::SetOutputDevice(normalized)) {
                    self.emit_err(err.to_string());
                }
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::ToggleCurrentTrackLike => {
                let (Some(api), Some(track)) = (self.api.clone(), self.queue.current()) else {
                    return true;
                };
                if track.id.starts_with("local:") {
                    return true;
                }
                let Some(uid) = self.uid else {
                    return true;
                };
                let track_id = track.id.clone();
                let liked = !self.liked_track_ids.contains(&track_id);
                let generation = self.account_generation;
                let tx = internal_tx.clone();
                tokio::spawn(async move {
                    let result = if liked {
                        api.like_track(uid, &track_id).await
                    } else {
                        api.unlike_track(uid, &track_id).await
                    };
                    let mapped = match result {
                        Ok(true) => Ok(()),
                        Ok(false) => Err(if liked {
                            "Не удалось поставить лайк"
                        } else {
                            "Не удалось снять лайк"
                        }
                        .into()),
                        Err(err) => Err(err.to_string()),
                    };
                    let _ = tx
                        .send(InternalMsg::TrackLikeToggled {
                            account_generation: generation,
                            track_id,
                            liked,
                            result: mapped,
                        })
                        .await;
                });
            }
            AppCommand::SetDiscordClientId(id) => {
                self.settings.discord_client_id = id;
                self.apply_discord_settings();
            }
            AppCommand::SetDiscordPreferences(preferences) => {
                self.settings.discord_preferences = preferences;
                self.apply_discord_settings();
            }
            AppCommand::SetWebFreeMode { enabled, reply } => {
                let before = self.is_web_free_mode();
                self.settings.web_free_mode = enabled;
                self.settings.save();
                if before != self.is_web_free_mode() {
                    self.refresh_streaming_policy(internal_tx, true).await;
                }
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                let _ = reply.send(Ok(()));
            }
            AppCommand::SetQuality(q) => {
                if self.is_web_free_mode() {
                    let _ = self
                        .ui_tx
                        .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                    return true;
                }
                self.settings.quality = q;
                self.settings.save();
                self.clear_cache();
                self.clear_preload();
                self.refresh_preload(internal_tx);
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::AddTrackToPlaylist {
                uid,
                kind,
                track_id,
                album_id,
            } => {
                if track_id.starts_with("local:") {
                    self.emit_err("Локальные файлы нельзя добавить в плейлист Яндекс Музыки");
                    return true;
                }
                let Some(api) = self
                    .api
                    .clone()
                    .filter(|_| self.uid == Some(uid) && kind > 0 && kind != 3)
                else {
                    self.emit_err("Добавлять треки можно только в свой плейлист");
                    return true;
                };
                let generation = self.account_generation;
                let tx = internal_tx.clone();
                let write = self.playlist_write.clone();
                tokio::spawn(async move {
                    let result = async {
                        let (track_id, album_id) = api
                            .resolve_playlist_track(&track_id, album_id)
                            .await
                            .map_err(|err| err.to_string())?;
                        let _guard = write.lock().await;
                        let revision = api
                            .get_playlist(uid, kind)
                            .await
                            .map_err(|err| err.to_string())?
                            .revision
                            .ok_or("Сервис не вернул ревизию плейлиста")?;
                        api.add_track_to_playlist(
                            uid,
                            kind,
                            revision,
                            &track_id,
                            album_id.as_deref(),
                        )
                        .await
                        .map(|_| ())
                        .map_err(|err| err.to_string())
                    }
                    .await;
                    let _ = tx
                        .send(InternalMsg::PlaylistChanged {
                            account_generation: generation,
                            uid,
                            kind,
                            result,
                        })
                        .await;
                });
            }
            AppCommand::EditPlaylist { uid, edit, reply } => {
                let Some(api) = self.api.clone().filter(|_| self.uid == Some(uid)) else {
                    let _ = reply.send(Err("Менять можно только свои плейлисты".into()));
                    return true;
                };
                let write = self.playlist_write.clone();
                let ui_tx = self.ui_tx.clone();
                let notify_kind = match &edit {
                    PlaylistEdit::Deduplicate { kind }
                    | PlaylistEdit::MoveTrack { kind, .. }
                    | PlaylistEdit::AddTracks { kind, .. }
                    | PlaylistEdit::RemoveTracks { kind, .. } => Some(*kind),
                    _ => None,
                };
                let always_notify = matches!(
                    &edit,
                    PlaylistEdit::MoveTrack { .. }
                        | PlaylistEdit::AddTracks { .. }
                        | PlaylistEdit::RemoveTracks { .. }
                );
                tokio::spawn(async move {
                    let _guard = write.lock().await;
                    let result = edit.apply(&api, uid).await;
                    if let (Ok(res), Some(kind)) = (&result, notify_kind)
                        && (always_notify || res.removed_count.unwrap_or(0) > 0)
                    {
                        let _ = ui_tx.send(EngineEvent::PlaylistTracksChanged { uid, kind });
                    }
                    let _ = reply.send(result);
                });
            }
            AppCommand::SetTrackLiked {
                track_id,
                liked,
                reply,
            } => {
                if track_id.starts_with("local:") {
                    let _ = reply.send(Err("Локальные файлы нельзя добавить в «Мне нравится»".into()));
                    return true;
                }
                let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
                    let _ = reply.send(Err("Аккаунт не авторизован".into()));
                    return true;
                };
                let result = if liked {
                    api.like_track(uid, &track_id).await
                } else {
                    api.unlike_track(uid, &track_id).await
                };
                let result = match result {
                    Ok(true) => {
                        if liked {
                            self.liked_track_ids.insert(track_id.clone());
                        } else {
                            self.liked_track_ids.remove(&track_id);
                        }
                        let _ = self
                            .ui_tx
                            .send(EngineEvent::TrackLikeUpdated { track_id, liked });
                        Ok(())
                    }
                    Ok(false) => Err(if liked {
                        "Не удалось поставить лайк"
                    } else {
                        "Не удалось снять лайк"
                    }
                    .into()),
                    Err(err) => Err(err.to_string()),
                };
                let _ = reply.send(result);
            }
            AppCommand::GetTrackSimilar { track_id, reply } => {
                if track_id.starts_with("local:") {
                    let _ = reply.send(Err(
                        "Похожие треки доступны только для каталога Яндекс Музыки".into(),
                    ));
                    return true;
                }
                let Some(api) = self.api.clone() else {
                    let _ = reply.send(Err("Аккаунт не авторизован".into()));
                    return true;
                };
                tokio::spawn(async move {
                    let _ = reply.send(
                        api.get_similar_tracks(&track_id)
                            .await
                            .map_err(|error| format!("{error:#}")),
                    );
                });
            }
            AppCommand::GetArtistBrief { artist_id, reply } => {
                let Some(api) = self.api.clone() else {
                    let _ = reply.send(Err("Аккаунт не авторизован".into()));
                    return true;
                };
                tokio::spawn(async move {
                    let _ = reply.send(
                        api.get_artist_brief_info(&artist_id)
                            .await
                            .map_err(|error| format!("{error:#}")),
                    );
                });
            }
            AppCommand::SetArtistLiked {
                artist_id,
                liked,
                reply,
            } => {
                let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
                    let _ = reply.send(Err("Аккаунт не авторизован".into()));
                    return true;
                };
                tokio::spawn(async move {
                    let result = match api.set_artist_liked(uid, &artist_id, liked).await {
                        Ok(true) => Ok(()),
                        Ok(false) => Err(if liked {
                            "Не удалось поставить лайк исполнителю"
                        } else {
                            "Не удалось снять лайк исполнителю"
                        }
                        .into()),
                        Err(error) => Err(format!("{error:#}")),
                    };
                    let _ = reply.send(result);
                });
            }
            AppCommand::SetCloseAction(close_to_tray) => {
                self.settings.close_action_asked = close_to_tray.is_some();
                if let Some(enabled) = close_to_tray {
                    self.settings.close_to_tray = enabled;
                }
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetMiniWindowPosition(position) => {
                self.settings.mini_window_position = position;
                self.settings.save();
            }
            AppCommand::SetMiniOnTrayMinimize(enabled) => {
                self.settings.mini_on_tray_minimize = enabled;
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetMiniCompactMode(compact) => {
                self.settings.mini_compact = compact;
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetMiniAlwaysOnTop(enabled) => {
                self.settings.mini_always_on_top = enabled;
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetLiquidGlass(enabled) => {
                self.settings.liquid_glass = enabled;
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetLiquidGlassOptions { strength, opacity } => {
                self.settings.liquid_glass_strength = strength.min(100);
                self.settings.liquid_glass_opacity = opacity.clamp(20, 90);
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetPlaybackSpeed(speed) => {
                let normalized = crate::settings::normalize_playback_speed(speed);
                self.settings.playback_speed = normalized;
                self.settings.save();
                if let Err(err) = self.audio.send(AudioCommand::SetSpeed(normalized)) {
                    self.emit_err(err.to_string());
                }
                self.refresh_preload(internal_tx);
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetPitchSemitones(semitones) => {
                let normalized = crate::settings::normalize_pitch_semitones(semitones);
                self.settings.pitch_semitones = normalized;
                self.settings.save();
                if let Err(err) = self.audio.send(AudioCommand::SetPitch(normalized)) {
                    self.emit_err(err.to_string());
                }
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::SetSkipSilence(enabled) => {
                self.settings.skip_silence = enabled;
                self.settings.save();
                if let Err(err) = self.audio.send(AudioCommand::SetSkipSilence(enabled)) {
                    self.emit_err(err.to_string());
                }
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::BindDeviceEqPreset {
                device_key,
                preset_name,
            } => {
                let key = device_key.trim();
                if !key.is_empty() {
                    if let Some(name) = preset_name
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        self.settings
                            .device_eq_presets
                            .insert(key.to_owned(), name.to_owned());
                    } else {
                        self.settings.device_eq_presets.remove(key);
                    }
                    self.settings.save();
                    let _ = self
                        .ui_tx
                        .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                }
            }
            AppCommand::GetBuiltinEqPresets(reply) => {
                let list = BUILTIN_EQ_PRESETS
                    .iter()
                    .map(|(name, bands)| CustomEqPreset {
                        name: (*name).to_owned(),
                        preamp_db: 0.0,
                        bands_db: *bands,
                    })
                    .collect();
                let _ = reply.send(list);
            }
            AppCommand::ListLocalFileEntries(reply) => {
                let _ = reply.send(self.local_files.entries().to_vec());
            }
            AppCommand::GroupLocalFolders(reply) => {
                let _ = reply.send(group_local_entries_by_folder(self.local_files.entries()));
            }
            AppCommand::ParseLrcLyrics { raw, reply } => {
                let _ = reply.send(parse_lrc_lyrics(&raw));
            }
            AppCommand::SetAbLoop { start_ms, end_ms } => {
                let next = normalize_ab_loop(start_ms, end_ms);
                self.ab_loop = next;
                self.ab_loop_track_id = self.queue.current().map(|t| t.id.clone());
                self.last_ab_seek_at = None;
                let _ = self.ui_tx.send(EngineEvent::AbLoopUpdated {
                    start_ms: next.0,
                    end_ms: next.1,
                });
            }
            AppCommand::RankPaletteTracks {
                tracks,
                query,
                limit,
                reply,
            } => {
                let _ = reply.send(rank_palette_tracks(&tracks, &query, limit));
            }
            AppCommand::QuickSearchCatalog { query, reply } => {
                let trimmed = query.trim().to_owned();
                if trimmed.len() < 2 {
                    let _ = reply.send(Ok(SearchResults::default()));
                    return true;
                }
                let Some(api) = self.api.clone() else {
                    let _ = reply.send(Ok(SearchResults::default()));
                    return true;
                };
                tokio::spawn(async move {
                    let result = api
                        .search_all(&trimmed, 0)
                        .await
                        .map_err(|error| error.to_string());
                    let _ = reply.send(result);
                });
            }
            AppCommand::ExportSettings(reply) => {
                let _ = reply.send(self.settings.clone());
            }
            AppCommand::ImportSettings { mut snapshot, reply } => {
                let before_web = self.is_web_free_mode();
                let before_quality = self.settings.quality;
                snapshot.crossfade_secs =
                    crate::settings::normalize_crossfade_secs(snapshot.crossfade_secs);
                snapshot.playback_speed =
                    crate::settings::normalize_playback_speed(snapshot.playback_speed);
                snapshot.pitch_semitones =
                    crate::settings::normalize_pitch_semitones(snapshot.pitch_semitones);
                snapshot.liquid_glass_strength = snapshot.liquid_glass_strength.min(100);
                snapshot.liquid_glass_opacity = snapshot.liquid_glass_opacity.clamp(20, 90);
                snapshot.volume = if snapshot.volume.is_finite() {
                    snapshot.volume.clamp(0.0, 2.0)
                } else {
                    0.35
                };
                if !snapshot
                    .offline_directory
                    .as_ref()
                    .is_some_and(|dir| dir.is_dir())
                {
                    snapshot.offline_directory = None;
                }
                self.settings = snapshot;
                self.settings.save();
                self.audio.update_dsp(self.settings.equalizer.clone());
                let _ = self.audio.send(AudioCommand::SetVolume(self.settings.volume));
                let _ = self.audio.send(AudioCommand::SetCrossfade(Duration::from_secs(
                    u64::from(self.settings.crossfade_secs),
                )));
                let _ = self
                    .audio
                    .send(AudioCommand::SetSpeed(self.settings.playback_speed));
                let _ = self
                    .audio
                    .send(AudioCommand::SetPitch(self.settings.pitch_semitones));
                let _ = self
                    .audio
                    .send(AudioCommand::SetSkipSilence(self.settings.skip_silence));
                let _ = self.audio.send(AudioCommand::SetOutputDevice(
                    self.settings.audio_output_device.clone(),
                ));
                self.apply_discord_settings();
                if CACHE_LIMITS_MB.contains(&self.settings.audio_cache_limit_mb) {
                    let _ = self
                        .disk_cache
                        .set_limit(self.settings.audio_cache_limit_mb)
                        .await;
                }
                if before_web != self.is_web_free_mode() {
                    self.refresh_streaming_policy(internal_tx, true).await;
                } else if before_quality != self.settings.quality {
                    self.clear_cache();
                    self.clear_preload();
                    self.refresh_preload(internal_tx);
                }
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                let _ = reply.send(Ok(self.settings.clone()));
            }
            AppCommand::SaveCustomEqPreset(mut preset) => {
                preset.name = preset.name.trim().to_owned();
                if preset.name.is_empty() {
                    return true;
                }
                preset.preamp_db = preset.preamp_db.clamp(-12.0, 12.0);
                for band in &mut preset.bands_db {
                    *band = band.clamp(-12.0, 12.0);
                }
                if let Some(existing) = self
                    .settings
                    .custom_eq_presets
                    .iter_mut()
                    .find(|p| p.name.eq_ignore_ascii_case(&preset.name))
                {
                    *existing = preset.clone();
                } else {
                    self.settings.custom_eq_presets.push(preset.clone());
                }
                self.settings.equalizer.preset_name = preset.name;
                self.settings.equalizer.preamp_db = preset.preamp_db;
                self.settings.equalizer.bands_db = preset.bands_db;
                self.settings.equalizer.enabled = true;
                self.settings.save();
                self.audio.update_dsp(self.settings.equalizer.clone());
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::DeleteCustomEqPreset(name) => {
                let target = name.trim();
                self.settings
                    .custom_eq_presets
                    .retain(|p| !p.name.eq_ignore_ascii_case(target));
                if self
                    .settings
                    .equalizer
                    .preset_name
                    .eq_ignore_ascii_case(target)
                {
                    self.settings.equalizer.preset_name = "Свой".to_owned();
                }
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::AddTrackBookmark {
                track_id,
                position_ms,
                label,
                reply,
            } => {
                if track_id.trim().is_empty() {
                    let _ = reply.send(Err("Отсутствует ID трека".into()));
                    return true;
                }
                let id = uuid::Uuid::new_v4().to_string();
                let clean_label = if label.trim().is_empty() {
                    let sec = position_ms / 1000;
                    format!("{}:{:02}", sec / 60, sec % 60)
                } else {
                    label.trim().chars().take(80).collect()
                };
                self.settings.bookmarks.push(TrackBookmark {
                    id,
                    track_id,
                    position_ms,
                    label: clean_label,
                });
                self.settings.bookmarks.sort_by_key(|b| b.position_ms);
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                let _ = reply.send(Ok(self.settings.bookmarks.clone()));
            }
            AppCommand::RemoveTrackBookmark { id, reply } => {
                self.settings.bookmarks.retain(|b| b.id != id);
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                let _ = reply.send(self.settings.bookmarks.clone());
            }
            AppCommand::RecordSearchHistory(query) => {
                let clean = query.trim().to_owned();
                if clean.chars().count() >= 2 {
                    let lower = clean.to_lowercase();
                    self.settings
                        .search_history
                        .retain(|item| item.to_lowercase() != lower);
                    self.settings.search_history.insert(0, clean);
                    self.settings.search_history.truncate(15);
                    self.settings.save();
                    let _ = self
                        .ui_tx
                        .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                }
            }
            AppCommand::ClearSearchHistory => {
                self.settings.search_history.clear();
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
            }
            AppCommand::QueryLikedTracks {
                tracks,
                mode,
                sort,
                query,
                reply,
            } => {
                let offline_ids: HashSet<String> = self
                    .uid
                    .filter(|_| !self.is_web_free_mode())
                    .and_then(|uid| self.offline.list(uid).ok())
                    .map(|lib| lib.tracks.into_iter().map(|entry| entry.track.id).collect())
                    .unwrap_or_default();
                let indices = filter_and_sort_liked_indices(&tracks, &offline_ids, mode, sort, &query);
                let _ = reply.send(indices);
            }
            AppCommand::FilterTrackList {
                tracks,
                query,
                reply,
            } => {
                let indices = filter_track_indices(&tracks, &query);
                let _ = reply.send(indices);
            }
            AppCommand::FormatPlaylistExport {
                title,
                tracks,
                format,
                reply,
            } => {
                let local_store = &self.local_files;
                let content = if format.eq_ignore_ascii_case("txt") {
                    playlist_io::format_txt(&tracks)
                } else {
                    playlist_io::format_m3u8(&title, &tracks, |id| {
                        local_store
                            .path_for(id)
                            .map(|p| p.to_string_lossy().into_owned())
                    })
                };
                let _ = reply.send(content);
            }
            AppCommand::ImportPlaylistContent { title, raw, reply } => {
                let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
                    let _ = reply.send(Err("Войдите в аккаунт для импорта плейлиста".into()));
                    return true;
                };
                let items = playlist_io::parse_import_items(&raw);
                let write = self.playlist_write.clone();
                tokio::spawn(async move {
                    let _guard = write.lock().await;
                    let result = playlist_io::import_playlist_items(api, uid, &title, items).await;
                    let _ = reply.send(result);
                });
            }
            AppCommand::SetScrobblerSettings { scrobbler, reply } => {
                self.settings.scrobbler = scrobbler;
                self.settings.save();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                let _ = reply.send(Ok(()));
            }
            AppCommand::ListLocalFiles(reply) => {
                let _ = reply.send(self.local_files.tracks());
            }
            AppCommand::AddLocalFiles { paths, reply } => {
                let tx = internal_tx.clone();
                let covers_dir = AppSettings::local_covers_dir();
                tokio::spawn(async move {
                    let (entries, first_error) = tokio::task::spawn_blocking(move || {
                        let mut ok = Vec::new();
                        let mut first_err = None;
                        for path in paths {
                            match probe_local_audio(&path, covers_dir.as_deref()) {
                                Ok(entry) => ok.push(entry),
                                Err(err) => {
                                    if first_err.is_none() {
                                        first_err = Some(err);
                                    }
                                }
                            }
                        }
                        (ok, first_err)
                    })
                    .await
                    .unwrap_or_else(|err| (Vec::new(), Some(err.to_string())));
                    let _ = tx
                        .send(InternalMsg::LocalFilesProbed {
                            entries,
                            first_error,
                            reply,
                        })
                        .await;
                });
            }
            AppCommand::RemoveLocalFile { track_id, reply } => {
                self.local_files.remove(&track_id);
                let tracks = self.local_files.tracks();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::LocalFilesUpdated(tracks.clone()));
                let _ = reply.send(tracks);
            }
            AppCommand::ClearLocalFiles(reply) => {
                self.local_files.clear();
                let tracks = self.local_files.tracks();
                let _ = self
                    .ui_tx
                    .send(EngineEvent::LocalFilesUpdated(tracks.clone()));
                let _ = reply.send(tracks);
            }
            AppCommand::SetAudioCacheLimit { limit_mb, reply } => {
                if self.is_web_free_mode() {
                    let _ = reply.send(Err("В веб-режиме дисковый кэш отключён".into()));
                } else if CACHE_LIMITS_MB.contains(&limit_mb) {
                    self.settings.audio_cache_limit_mb = limit_mb;
                    self.settings.save();
                    let result =
                        self.disk_cache.set_limit(limit_mb).await.map_err(|error| {
                            format!("Не удалось освободить место в кэше: {error}")
                        });
                    let _ = reply.send(result);
                } else {
                    let _ = reply.send(Err("Недопустимый размер кэша".into()));
                }
            }
            AppCommand::ClearAudioCache(reply) => {
                if self.is_web_free_mode() {
                    let _ = reply.send(Err("В веб-режиме дисковый кэш отключён".into()));
                    return true;
                }
                let result = self
                    .disk_cache
                    .clear()
                    .await
                    .map_err(|error| format!("Не удалось очистить кэш: {error}"));
                self.clear_cache();
                let _ = reply.send(result);
            }
            AppCommand::GetPins { uid, reply } => {
                let Some(api) = self.api.clone().filter(|_| self.uid == Some(uid)) else {
                    let _ = reply.send(Err("Аккаунт не авторизован".into()));
                    return true;
                };
                tokio::spawn(async move {
                    let _ = reply.send(api.get_pins().await.map_err(|error| format!("{error:#}")));
                });
            }
            AppCommand::SetPin {
                uid,
                id,
                playlist_owner,
                seeds,
                pinned,
                reply,
            } => {
                let Some(api) = self.api.clone().filter(|_| self.uid == Some(uid)) else {
                    let _ = reply.send(Err("Аккаунт не авторизован".into()));
                    return true;
                };
                tokio::spawn(async move {
                    let _ = reply.send(
                        api.set_pin(id, playlist_owner, seeds, pinned)
                            .await
                            .map_err(|error| format!("{error:#}")),
                    );
                });
            }
            AppCommand::GetOfflineDirectory(reply) => {
                let _ = reply.send(self.settings.offline_dir());
            }
            AppCommand::SetOfflineDirectory { directory, reply } => {
                let result = self.set_offline_directory(directory).await;
                let _ = reply.send(result);
            }
            AppCommand::GetOfflineTracks(reply) => {
                if self.is_web_free_mode() {
                    let _ = reply.send(Ok(OfflineLibrary::default()));
                    return true;
                }
                let result = self
                    .uid
                    .ok_or_else(|| "Войдите в аккаунт".into())
                    .and_then(|uid| self.offline_library(uid));
                let _ = reply.send(result);
            }
            AppCommand::DownloadTrackOffline {
                track_id,
                expected_uid,
                reply,
            } => {
                if self.uid == Some(expected_uid) {
                    self.download_offline(track_id, reply, internal_tx);
                } else {
                    let _ = reply.send(Err("Загрузка отменена".into()));
                }
            }
            AppCommand::PrepareOfflinePlaylist {
                owner,
                kind,
                expected_uid,
                reply,
            } => {
                self.prepare_offline_playlist(owner, kind, expected_uid, reply, internal_tx);
            }
            AppCommand::RemoveTrackOffline { track_id, reply } => {
                let result = if let Some(uid) = self.uid {
                    if track_id.is_none() {
                        self.cancel_offline_jobs(Some(uid));
                    }
                    self.offline
                        .remove(uid, track_id.as_deref())
                        .map_err(|error| format!("Не удалось удалить скачанное: {error}"))
                        .and_then(|()| self.offline_library(uid))
                } else {
                    Err("Войдите в аккаунт".into())
                };
                let _ = reply.send(result);
            }
            AppCommand::FetchLyrics(track_id) => {
                let offline = self.offline_mode;
                let api = self.api.clone();
                let ui_tx = self.ui_tx.clone();
                let local_path = if track_id.starts_with("local:") {
                    self.local_files.path_for(&track_id)
                } else {
                    None
                };
                tokio::spawn(async move {
                    let (lyrics, plus_required) = if track_id.starts_with("local:") {
                        let local = tokio::task::spawn_blocking(move || {
                            local_path.and_then(|p| load_local_sidecar_for_path(&p))
                        })
                        .await
                        .unwrap_or(None);
                        (local, false)
                    } else if let Some(api) = api.filter(|_| !offline) {
                        match api.get_track_lyrics(&track_id).await {
                            Ok(text) => {
                                let tid = track_id.clone();
                                let copy = text.clone();
                                let _ = tokio::task::spawn_blocking(move || {
                                    crate::lyrics_cache::write_cached_lyrics(&tid, &copy);
                                })
                                .await;
                                (Some(text), false)
                            }
                            Err(err) => {
                                let plus_err = matches!(
                                    &err,
                                    ApiError::ServerMessage(msg)
                                        if msg == crate::api::LYRICS_PLUS_REQUIRED_ERR
                                );
                                debug!("не удалось получить текст трека {track_id}: {err}");
                                let tid = track_id.clone();
                                let cached = tokio::task::spawn_blocking(move || {
                                    crate::lyrics_cache::read_cached_lyrics(&tid)
                                })
                                .await
                                .unwrap_or(None);
                                let needs_plus = plus_err && cached.is_none();
                                (cached, needs_plus)
                            }
                        }
                    } else {
                        let tid = track_id.clone();
                        let cached = tokio::task::spawn_blocking(move || {
                            crate::lyrics_cache::read_cached_lyrics(&tid)
                        })
                        .await
                        .unwrap_or(None);
                        (cached, false)
                    };
                    let parsed = lyrics.as_deref().map(parse_lrc_lyrics);
                    let _ = ui_tx.send(EngineEvent::LyricsLoaded {
                        track_id,
                        lyrics,
                        parsed,
                        plus_required,
                    });
                });
            }
            AppCommand::GetMiniState(reply) => {
                let track = match self.phase {
                    PlaybackPhase::Idle | PlaybackPhase::WaitingForWave => None,
                    _ => self.queue.current().cloned(),
                };
                let track_liked = track
                    .as_ref()
                    .is_some_and(|t| self.liked_track_ids.contains(&t.id));
                let current_index = self.queue.current_index();
                let upcoming = match current_index {
                    Some(idx) => self
                        .queue
                        .tracks()
                        .iter()
                        .skip(idx + 1)
                        .take(8)
                        .cloned()
                        .collect(),
                    None => Vec::new(),
                };
                let _ = reply.send(MiniPlaybackSnapshot {
                    track,
                    position_ms: self.position.as_millis() as u64,
                    phase: self.phase,
                    track_liked,
                    volume: self.settings.volume,
                    speed: self.settings.playback_speed,
                    pitch_semitones: self.settings.pitch_semitones,
                    current_index,
                    upcoming,
                });
            }
            AppCommand::SyncUi => {
                let _ = self
                    .ui_tx
                    .send(EngineEvent::SettingsUpdated(self.settings.clone()));
                let _ = self
                    .ui_tx
                    .send(EngineEvent::LocalFilesUpdated(self.local_files.tracks()));
                let _ = self
                    .ui_tx
                    .send(EngineEvent::AudioCacheStatus(self.disk_cache.status()));
                let _ = self
                    .ui_tx
                    .send(EngineEvent::DiscordStatus(self.discord.current_status()));
                self.emit_wave_state(None);
                self.emit_playback_options();
                if let Some(about) = self.account.clone() {
                    let _ = self.ui_tx.send(EngineEvent::Authorized {
                        account: about,
                        offline: self.offline_mode,
                    });
                    if let Some(uid) = self.uid {
                        for track_id in self.offline_jobs.keys() {
                            let _ = self.ui_tx.send(EngineEvent::OfflineDownloadProgress {
                                uid,
                                track_id: track_id.clone(),
                                stage: "downloading",
                            });
                        }
                    }
                    self.emit_queue();
                    self.emit_playback();
                    if let Some(format) = &self.current_stream_format
                        && self.queue.current().is_some_and(|t| t.id == format.track_id)
                    {
                        let _ = self.ui_tx.send(EngineEvent::StreamFormat(format.clone()));
                    }
                    for job in self.catalog.values() {
                        if let Some(event) = &job.event {
                            let _ = self.ui_tx.send(event.clone());
                        }
                    }
                } else {
                    let _ = self.ui_tx.send(EngineEvent::SignedOut);
                }
            }
            AppCommand::SaveSession => self.flush_session().await,
            AppCommand::Shutdown => return false,
        }
        true
    }

    fn cancel_catalog_request(&mut self, slot: CatalogSlot) {
        if let Some(job) = self.catalog.remove(&slot) {
            job.task.abort();
        }
    }

    fn clear_catalog(&mut self) {
        self.landing_cache = None;
        for (_, job) in self.catalog.drain() {
            job.task.abort();
        }
    }

    fn start_catalog_request(
        &mut self,
        request_id: u64,
        request: CatalogRequest,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
            let _ = self.ui_tx.send(EngineEvent::RequestFailed {
                request_id,
                message: "Сначала выполните авторизацию".to_owned(),
            });
            return;
        };
        let slot = request.slot();
        if self
            .catalog
            .get(&slot)
            .is_some_and(|job| request_id < job.request_id)
        {
            return;
        }
        if matches!(request, CatalogRequest::Landing { force: false })
            && let Some((_, feed)) = self
                .landing_cache
                .as_ref()
                .filter(|(loaded, _)| loaded.elapsed() < LANDING_CACHE_TTL)
        {
            let _ = self.ui_tx.send(EngineEvent::LandingLoaded {
                request_id,
                feed: feed.clone(),
            });
            return;
        }
        self.cancel_catalog_request(slot);
        let tx = internal_tx.clone();
        let task = tokio::spawn(async move {
            let event = request
                .fetch(&api, uid, request_id, |event| {
                    let _ = tx.try_send(InternalMsg::CatalogPreview {
                        slot,
                        request_id,
                        event,
                    });
                })
                .await
                .unwrap_or_else(|err| EngineEvent::RequestFailed {
                    request_id,
                    message: err.to_string(),
                });
            let _ = tx
                .send(InternalMsg::CatalogReady {
                    slot,
                    request_id,
                    event,
                })
                .await;
        });
        self.catalog.insert(
            slot,
            CatalogJob {
                request_id,
                task,
                event: None,
            },
        );
    }

    async fn handle_sign_in(
        &mut self,
        token: String,
        save_to_keyring: bool,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        let token = token.trim().to_owned();
        let client = match YandexMusicClient::new(token.clone()) {
            Ok(c) => Arc::new(c),
            Err(err) => {
                self.emit_err(err.to_string());
                return;
            }
        };

        let (mut about, offline) = match client.verify_token().await {
            Ok(about) => (about, false),
            Err(error) => {
                if matches!(
                    error,
                    ApiError::Unauthorized | ApiError::UnexpectedStatus { status: 403, .. }
                ) && let Err(error) = self.offline.forget_account(Some(&token))
                {
                    warn!("не удалось удалить профиль для офлайн-входа: {error}");
                }
                let saved = if !save_to_keyring
                    && !self.settings.web_free_mode
                    && matches!(error, ApiError::HttpChain(_))
                {
                    self.offline.offline_account(&token)
                } else {
                    None
                };
                let Some(about) = saved else {
                    self.emit_err(format!("ошибка проверки токена: {error}"));
                    return;
                };
                (about, true)
            }
        };
        if !offline {
            if let Ok(details) = client.account_details().await
                && details.uid == about.uid
            {
                about.avatar_id = details.avatar_id.or(about.avatar_id);
                about.public_name = details.public_name.or(about.public_name);
                about.masked_phone = details.masked_phone.or(about.masked_phone);
            }
            let credential_saved = if save_to_keyring {
                self.token_store
                    .save_token(&token)
                    .inspect_err(|error| warn!("не удалось сохранить токен в keyring: {error}"))
                    .is_ok()
            } else {
                true
            };
            if credential_saved
                && let Err(error) = self.offline.remember_account(about.clone(), &token)
            {
                warn!("не удалось сохранить профиль для офлайн-входа: {error}");
            }
        }
        let uid = about.uid;
        let account_changed = self.uid != Some(uid);
        if account_changed {
            self.account_generation = self.account_generation.wrapping_add(1);
            self.clear_catalog();
            self.cancel_offline_jobs(None);
            self.wave_filters = WaveFilters::default();
            self.set_wave_active(false);
            self.clear_cache();
            self.queue = PlayQueue::default();
            self.resume_point = None;
            self.session_dirty = false;
            self.position_dirty = false;
            self.stop_playback(PlaybackPhase::Idle);
        }
        let was_web_mode = self.is_web_free_mode();
        self.uid = Some(uid);
        self.account = Some(about.clone());
        self.api = Some(client);
        self.offline_mode = offline;
        if account_changed || was_web_mode != self.is_web_free_mode() {
            self.refresh_streaming_policy(internal_tx, !account_changed)
                .await;
        }
        let _ = self.ui_tx.send(EngineEvent::Authorized {
            account: about,
            offline,
        });
        if account_changed {
            self.restore_session(uid, internal_tx);
        }
    }

    fn is_web_free_mode(&self) -> bool {
        self.settings.uses_web_free_mode(
            self.account
                .as_ref()
                .is_some_and(|account| account.has_plus),
        )
    }

    async fn refresh_streaming_policy(
        &mut self,
        internal_tx: &mpsc::Sender<InternalMsg>,
        reload: bool,
    ) {
        let web_mode = self.is_web_free_mode();
        self.clear_cache();
        let active = reload
            && matches!(
                self.phase,
                PlaybackPhase::Loading | PlaybackPhase::Playing | PlaybackPhase::Paused
            );
        let position = self.position;
        let paused = !self.play_when_ready;
        if active {
            self.stop_playback(PlaybackPhase::Idle);
        }
        let cache_result = if web_mode {
            self.cancel_offline_jobs(self.uid);
            self.disk_cache.suspend().await
        } else {
            async {
                self.disk_cache
                    .set_limit(self.settings.audio_cache_limit_mb)
                    .await?;
                self.disk_cache.initialize().await
            }
            .await
        };
        if let Err(error) = cache_result {
            warn!("не удалось обновить настройки аудиокэша: {error}");
        }
        if active {
            self.start_current_track_at(internal_tx, position, paused);
        }
    }

    async fn set_offline_directory(
        &mut self,
        directory: Option<PathBuf>,
    ) -> Result<PathBuf, String> {
        if !self.offline_jobs.is_empty() || self.offline_playlist_job.is_some() {
            return Err("Дождитесь завершения загрузок".into());
        }
        if self
            .active_fetch_task
            .as_ref()
            .is_some_and(|task| !task.is_finished())
        {
            return Err("Дождитесь начала воспроизведения текущего трека".into());
        }
        let mut settings = self.settings.clone();
        settings.offline_directory = directory;
        let path = settings
            .offline_dir()
            .ok_or("Папка скачанного недоступна")?;
        let source = self.offline.clone();
        let destination = path.clone();
        let (offline, settings) = tokio::task::spawn_blocking(move || {
            let offline = source.relocate(destination, || settings.save_checked())?;
            Ok::<_, std::io::Error>((offline, settings))
        })
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| format!("Не удалось перенести скачанное: {error}"))?;
        self.offline = offline;
        self.settings = settings;
        Ok(path)
    }

    fn offline_library(&self, uid: u64) -> Result<OfflineLibrary, String> {
        self.offline
            .list(uid)
            .map_err(|error| format!("Не удалось открыть скачанное: {error}"))
    }

    fn cancel_offline_jobs(&mut self, uid: Option<u64>) {
        if let Some((_, task)) = self.offline_playlist_job.take() {
            task.abort();
        }
        for (track_id, (_, task)) in self.offline_jobs.drain() {
            task.abort();
            if let Some(uid) = uid {
                let _ = self.ui_tx.send(EngineEvent::OfflineDownloadProgress {
                    uid,
                    track_id,
                    stage: "canceled",
                });
            }
        }
    }

    fn prepare_offline_playlist(
        &mut self,
        owner: u64,
        kind: u64,
        uid: u64,
        reply: OfflineReply,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        if self.is_web_free_mode() {
            let _ = reply.send(Err("Офлайн-загрузка недоступна в веб-режиме".into()));
            return;
        }
        let Some(api) = self.api.clone().filter(|_| self.uid == Some(uid)) else {
            let _ = reply.send(Err(
                "Подключитесь к интернету, чтобы скачать плейлист".into()
            ));
            return;
        };
        if self.offline_playlist_job.is_some() {
            let _ = reply.send(Err("Уже загружается другой плейлист".into()));
            return;
        }
        self.offline_job_id = self.offline_job_id.wrapping_add(1);
        let job_id = self.offline_job_id;
        let tx = internal_tx.clone();
        let task = tokio::spawn(async move {
            let result = async {
                let account = api.verify_token().await.map_err(|error| {
                    format!("Не удалось проверить подписку Яндекс Плюс: {error}")
                })?;
                if account.uid != uid || !account.has_plus {
                    return Err(PLUS_REQUIRED.into());
                }
                let playlist = if owner == uid && kind == 3 {
                    let tracks = api
                        .get_liked_tracks()
                        .await
                        .map_err(|error| error.to_string())?;
                    Playlist {
                        title: "Мне нравится".into(),
                        tracks: tracks
                            .into_iter()
                            .map(|track| PlaylistTrackItem {
                                track: Some(track),
                                ..PlaylistTrackItem::default()
                            })
                            .collect(),
                        ..Playlist::default()
                    }
                } else {
                    api.get_playlist(owner, kind)
                        .await
                        .map_err(|error| error.to_string())?
                };
                let uri = playlist
                    .cover
                    .as_ref()
                    .and_then(|cover| {
                        cover
                            .uri
                            .as_deref()
                            .or_else(|| cover.items_uri.first().map(String::as_str))
                    })
                    .or(playlist.og_image.as_deref());
                let cover = match uri {
                    Some(uri) => api.download_cover(uri).await,
                    None => None,
                };
                Ok((playlist, cover))
            }
            .await;
            let _ = tx
                .send(InternalMsg::OfflinePlaylistReady {
                    owner,
                    kind,
                    uid,
                    job_id,
                    result,
                    reply,
                })
                .await;
        });
        self.offline_playlist_job = Some((job_id, task));
    }

    fn download_offline(
        &mut self,
        track_id: String,
        reply: OfflineDownloadReply,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        if track_id.starts_with("local:") {
            let _ = reply.send(Err("Локальный файл уже сохранён на компьютере".into()));
            return;
        }
        if self.is_web_free_mode() {
            let _ = reply.send(Err("Офлайн-загрузка недоступна в веб-режиме".into()));
            return;
        }
        let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
            let _ = reply.send(Err(PLUS_REQUIRED.into()));
            return;
        };
        if track_id.is_empty() || self.offline_jobs.contains_key(&track_id) {
            let _ = reply.send(Err("Не удалось поставить трек на загрузку".into()));
            return;
        }
        let quality = self.settings.quality;
        self.offline_job_id = self.offline_job_id.wrapping_add(1);
        let job_id = self.offline_job_id;
        let tx = internal_tx.clone();
        let ui = self.ui_tx.clone();
        let disk_cache = self.disk_cache.clone();
        let id = track_id.clone();
        let task = tokio::spawn(async move {
            let progress = |stage| {
                let _ = ui.send(EngineEvent::OfflineDownloadProgress {
                    uid,
                    track_id: id.clone(),
                    stage,
                });
            };
            progress("checking");
            let result =
                fetch_offline_download(&api, uid, &id, quality, &disk_cache, progress).await;
            let _ = tx
                .send(InternalMsg::OfflineDownloadReady {
                    uid,
                    track_id: id,
                    job_id,
                    result,
                    reply,
                })
                .await;
        });
        self.offline_jobs.insert(track_id, (job_id, task));
    }

    fn clear_cache(&mut self) {
        self.cache_generation = self.cache_generation.wrapping_add(1);
        self.cache.clear();
    }

    fn restore_session(&mut self, uid: u64, internal_tx: &mpsc::Sender<InternalMsg>) {
        if let Some(saved) = PlayerSession::load(uid) {
            self.session_epoch = saved.epoch.max(self.session_epoch);
            self.queue = saved.queue;
            if let Some(wave) = saved.wave {
                self.wave_filters = wave.filters;
                self.wave_station = wave.station;
                self.wave_session.radio_session_id = wave.radio_session_id;
                self.wave_cursor = wave.cursor;
                self.wave_session.batch_id = wave.batch_id;
                self.wave_track_batches = wave.track_batches;
                self.set_wave_active(true);
            }
            if let Some(track) = self.queue.current() {
                let position = track.duration_ms.map_or(saved.position_ms, |duration| {
                    saved.position_ms.min(duration.saturating_sub(1))
                });
                self.start_current_track_at(internal_tx, Duration::from_millis(position), true);
            }
        }
        self.emit_queue();
        self.emit_playback_options();
    }

    fn mark_session_dirty(&mut self) {
        self.session_dirty = true;
        self.position_dirty = false;
        self.session_epoch = self.session_epoch.wrapping_add(1).max(1);
    }

    fn note_position(&mut self) {
        if let Some(index) = self.queue.current_index() {
            let point = (index, self.position);
            if self.resume_point != Some(point) {
                self.resume_point = Some(point);
                self.position_dirty = true;
            }
        }
    }

    fn current_session_snapshot(&self, uid: u64) -> PlayerSession {
        let (index, position_ms) = self.resume_point.map_or((None, 0), |(index, position)| {
            (Some(index), position.as_millis() as u64)
        });
        PlayerSession {
            uid,
            epoch: self.session_epoch,
            queue: self.queue.for_resume(index),
            position_ms,
            wave: self.wave_active.then(|| SavedWave {
                filters: self.wave_filters.clone(),
                station: self.wave_station.clone(),
                radio_session_id: self.wave_session.radio_session_id.clone(),
                cursor: self.wave_cursor.clone(),
                batch_id: self.wave_session.batch_id.clone(),
                track_batches: self.wave_track_batches.clone(),
            }),
        }
    }

    fn save_session(&mut self) {
        let Some(uid) = self.uid else {
            return;
        };
        if self.session_dirty {
            let session = self.current_session_snapshot(uid);
            self.session_writer.schedule_full(session);
            self.session_dirty = false;
            self.position_dirty = false;
        } else if self.position_dirty {
            let (index, position_ms) = self.resume_point.map_or((None, 0), |(index, position)| {
                (Some(index), position.as_millis() as u64)
            });
            let track_id = index
                .and_then(|i| self.queue.tracks().get(i))
                .map(|track| track.id.clone())
                .unwrap_or_default();
            self.session_writer.schedule_position(PlayerPosition {
                uid,
                epoch: self.session_epoch,
                index,
                track_id,
                position_ms,
            });
            self.position_dirty = false;
        }
    }

    async fn flush_session(&mut self) {
        if matches!(self.phase, PlaybackPhase::Playing | PlaybackPhase::Paused)
            && (!self.restoring_track || self.audio_load_sent)
        {
            // Снимок обрабатывается аудиопотоком после уже поставленной в очередь перемотки.
            let (reply, result) = oneshot::channel();
            if self
                .audio
                .send(AudioCommand::SnapshotPosition(reply))
                .is_ok()
                && let Ok(Ok(Some((id, position)))) =
                    tokio::time::timeout(Duration::from_millis(250), result).await
                && id == self.active_fetch_seq
            {
                self.position = position;
                self.note_position();
            }
        }
        if let Some(uid) = self.uid
            && (self.session_dirty || self.position_dirty)
        {
            let session = self.current_session_snapshot(uid);
            self.session_writer.schedule_full(session);
            self.session_dirty = false;
            self.position_dirty = false;
        }
        self.session_writer.flush().await;
    }

    fn allocate_playback_id(&mut self) -> u64 {
        self.next_playback_seq = self.next_playback_seq.wrapping_add(1).max(1);
        self.next_playback_seq
    }

    fn invalidate_audio_load(&mut self) {
        if let Some(task) = self.active_fetch_task.take() {
            task.abort();
        }
        self.active_fetch_seq = self.allocate_playback_id();
        self.web_skip_pending = None;
        self.pending_disk_record = None;
        self.buffered_audio = None;
        self.buffered_flac_active = false;
        self.buffered_flac_failed = false;
        self.load_started_at = None;
        self.audio_load_sent = false;
        self.restoring_track = false;
        self.track_started = false;
        self.next_prefetch_at = None;
        self.current_stream_format = None;
        self.reset_scrobble();
    }

    fn reset_ab_loop_for_track(&mut self, next_track_id: Option<&str>) {
        if self.ab_loop_track_id.as_deref() == next_track_id && next_track_id.is_some() {
            return;
        }
        let had_loop = self.ab_loop != (None, None);
        self.ab_loop = (None, None);
        self.ab_loop_track_id = next_track_id.map(str::to_owned);
        self.last_ab_seek_at = None;
        if had_loop {
            let _ = self.ui_tx.send(EngineEvent::AbLoopUpdated {
                start_ms: None,
                end_ms: None,
            });
        }
    }

    fn stop_playback(&mut self, phase: PlaybackPhase) {
        self.invalidate_audio_load();
        self.clear_preload();
        self.reset_ab_loop_for_track(None);
        self.phase = phase;
        self.position = Duration::ZERO;
        let _ = self.audio.send(AudioCommand::Stop);
        self.emit_playback();
        self.sync_discord();
    }

    fn emit_playback(&self) {
        let track = match self.phase {
            PlaybackPhase::Idle | PlaybackPhase::WaitingForWave => None,
            _ => self.queue.current().cloned(),
        };
        let track_liked = track
            .as_ref()
            .is_some_and(|t| self.liked_track_ids.contains(&t.id));
        let next_track = track
            .as_ref()
            .and_then(|_| self.queue.peek_next(self.wave_active).cloned());
        let _ = self.ui_tx.send(EngineEvent::PlaybackState {
            track,
            track_liked,
            next_track,
            position: self.position,
            phase: self.phase,
            play_when_ready: self.play_when_ready,
        });
    }

    fn emit_playback_options(&self) {
        let _ = self.ui_tx.send(EngineEvent::PlaybackOptions {
            repeat: self.queue.repeat(),
            shuffle: self.queue.is_shuffled(),
        });
    }

    fn emit_queue(&mut self) {
        self.queue_revision += 1;
        let _ = self.ui_tx.send(EngineEvent::QueueUpdated {
            tracks: self.queue.tracks().to_vec(),
            current_index: self.queue.current_index(),
            next_track: self.queue.peek_next(self.wave_active).cloned(),
            revision: self.queue_revision,
        });
    }

    fn edit_queue(&mut self, edit: QueueEdit, internal_tx: &mpsc::Sender<InternalMsg>) {
        let current = self.queue.current_index();
        let removed_current = match edit {
            QueueEdit::Remove { index } => {
                if !self.queue.remove(index, self.wave_active) {
                    return;
                }
                current == Some(index)
            }
            QueueEdit::Move { from, to } => {
                if !self.queue.move_track(from, to) {
                    return;
                }
                false
            }
            QueueEdit::Clear => {
                self.queue.clear_pending();
                if self.wave_active || self.wave_start_task.is_some() {
                    self.set_wave_active(false);
                }
                false
            }
        };
        self.cancel_catalog_request(CatalogSlot::Autoplay);
        self.mark_session_dirty();
        if removed_current && self.queue.current().is_some() {
            self.start_current_track_at(internal_tx, Duration::ZERO, !self.play_when_ready);
        } else {
            if self.queue.current_index().is_none() {
                self.resume_point = None;
            } else {
                self.note_position();
            }
            self.emit_queue();
            if removed_current || self.phase == PlaybackPhase::WaitingForWave {
                if removed_current && self.wave_active {
                    self.set_wave_active(false);
                }
                if !self.wave_active {
                    self.stop_playback(PlaybackPhase::Idle);
                }
            } else if matches!(self.phase, PlaybackPhase::Playing | PlaybackPhase::Paused) {
                self.emit_playback();
                self.refresh_preload(internal_tx);
            }
        }
    }

    fn seek(&mut self, pos: Duration) {
        if matches!(self.phase, PlaybackPhase::Playing | PlaybackPhase::Paused) {
            let duration = self.queue.current().and_then(|track| track.duration_ms);
            let target = duration.map_or(pos, |ms| pos.min(Duration::from_millis(ms)));
            if self.restoring_track && !self.audio_load_sent {
                self.position = target;
                self.note_position();
                self.emit_playback();
            } else if let Err(err) = self.audio.send(AudioCommand::Seek(target)) {
                self.emit_err(err.to_string());
            }
        }
    }

    fn set_playing(&mut self, playing: bool, internal_tx: &mpsc::Sender<InternalMsg>) {
        match self.phase {
            PlaybackPhase::Error if playing => {
                self.start_current_track_at(internal_tx, self.position, false)
            }
            PlaybackPhase::WaitingForWave => {
                self.play_when_ready = playing;
                if playing {
                    self.advance(false, internal_tx);
                } else {
                    self.emit_playback();
                }
            }
            PlaybackPhase::Loading if self.play_when_ready != playing => {
                self.play_when_ready = playing;
                if self.audio_load_sent {
                    self.send_play_pause(playing);
                }
                self.emit_playback();
            }
            PlaybackPhase::Playing | PlaybackPhase::Paused if self.play_when_ready != playing => {
                self.play_when_ready = playing;
                if !self.restoring_track || self.audio_load_sent {
                    self.send_play_pause(playing);
                }
            }
            _ => {}
        }
    }

    fn send_play_pause(&mut self, playing: bool) {
        let command = if playing {
            AudioCommand::Play
        } else {
            AudioCommand::Pause
        };
        if let Err(err) = self.audio.send(command) {
            self.phase = PlaybackPhase::Error;
            self.emit_playback();
            self.sync_discord();
            self.emit_err(err.to_string());
        }
    }

    fn advance(&mut self, automatic: bool, internal_tx: &mpsc::Sender<InternalMsg>) {
        let fade_out = if automatic {
            Duration::ZERO
        } else {
            Duration::from_millis(250)
        };
        if let Some(next_track) = self.queue.next(automatic, self.wave_active).cloned() {
            if !automatic
                && !self.restoring_track
                && let Some(preloaded) = self
                    .preloaded
                    .take()
                    .filter(|item| item.track.id == next_track.id)
            {
                self.invalidate_audio_load();
                self.active_fetch_seq = preloaded.playback_id;
                self.pending_disk_record = preloaded.pending_disk_record;
                self.current_stream_format = Some(preloaded.format.clone());
                self.load_started_at = Some(Instant::now());
                self.position = Duration::ZERO;
                self.reset_ab_loop_for_track(Some(&next_track.id));
                self.phase = PlaybackPhase::Loading;
                self.play_when_ready = true;
                self.note_position();
                self.mark_session_dirty();
                self.emit_queue();
                self.emit_playback();
                let _ = self.ui_tx.send(EngineEvent::StreamFormat(preloaded.format));
                self.sync_discord();
                match self.audio.send(AudioCommand::PromotePreloaded {
                    playback_id: preloaded.playback_id,
                    fade_out,
                }) {
                    Ok(()) => {
                        self.audio_load_sent = true;
                    }
                    Err(err) => {
                        self.phase = PlaybackPhase::Error;
                        self.emit_playback();
                        self.emit_err(err.to_string());
                    }
                }
                return;
            }
            self.start_current_track_with_fade(internal_tx, Duration::ZERO, false, fade_out);
        } else if self.wave_active {
            if self.phase != PlaybackPhase::WaitingForWave {
                self.emit_queue();
                self.stop_playback(PlaybackPhase::WaitingForWave);
            }
            self.maybe_refill_wave(internal_tx);
        } else {
            self.emit_queue();
            self.stop_playback(PlaybackPhase::Idle);
        }
    }

    fn start_current_track(&mut self, internal_tx: &mpsc::Sender<InternalMsg>) {
        self.start_current_track_at(internal_tx, Duration::ZERO, false);
    }

    fn start_current_track_at(
        &mut self,
        internal_tx: &mpsc::Sender<InternalMsg>,
        position: Duration,
        restore_paused: bool,
    ) {
        self.start_current_track_with_fade(internal_tx, position, restore_paused, Duration::ZERO);
    }

    fn start_current_track_with_fade(
        &mut self,
        internal_tx: &mpsc::Sender<InternalMsg>,
        position: Duration,
        restore_paused: bool,
        fade_out: Duration,
    ) {
        let Some(track) = self.queue.current().cloned() else {
            return;
        };
        if self.uid.is_none() && !track.id.starts_with("local:") {
            return;
        }

        let should_fade =
            !restore_paused && !fade_out.is_zero() && self.phase == PlaybackPhase::Playing;
        self.invalidate_audio_load();
        self.clear_preload();
        self.reset_ab_loop_for_track(Some(&track.id));
        self.load_started_at = Some(Instant::now());
        self.position = position;
        self.phase = if restore_paused {
            PlaybackPhase::Paused
        } else {
            PlaybackPhase::Loading
        };
        self.play_when_ready = !restore_paused;
        self.restoring_track = restore_paused;
        self.note_position();
        self.mark_session_dirty();
        self.emit_queue();
        self.emit_playback();
        self.sync_discord();
        let stop_cmd = if should_fade {
            AudioCommand::FadeOutStop(fade_out)
        } else {
            AudioCommand::Stop
        };
        if let Err(err) = self.audio.send(stop_cmd) {
            self.phase = PlaybackPhase::Error;
            self.emit_playback();
            self.emit_err(err.to_string());
            return;
        }

        self.fetch_track(track, internal_tx, None);
    }

    fn fetch_track(
        &mut self,
        track: Track,
        internal_tx: &mpsc::Sender<InternalMsg>,
        failed_local: Option<TrackAudio>,
    ) {
        if track.id.starts_with("local:") {
            let seq = self.active_fetch_seq;
            let cache_generation = self.cache_generation;
            let disk_cache = self.disk_cache.clone();
            let disk_key =
                AudioCacheKey::new(self.uid.unwrap_or(0), &track.id, self.settings.quality);
            let disk_generation = disk_cache.generation();
            let local_path = self.local_files.path_for(&track.id);
            let tx = internal_tx.clone();
            let handle = tokio::spawn(async move {
                let event = match local_path {
                    Some(path) => match tokio::task::spawn_blocking(move || std::fs::read(&path))
                        .await
                    {
                        Ok(Ok(raw)) => {
                            let bytes: Arc<[u8]> = Arc::from(raw);
                            let format = detect_stream_format(
                                &track.id,
                                &bytes,
                                None,
                                None,
                                track.duration_ms,
                            );
                            InternalMsg::AudioFetched {
                                seq,
                                cache_generation,
                                track,
                                streamed: false,
                                audio: TrackAudio {
                                    bytes,
                                    disk_key,
                                    disk_generation,
                                    origin: AudioOrigin::Offline,
                                    format,
                                },
                            }
                        }
                        Ok(Err(err)) => InternalMsg::FetchFailed {
                            seq,
                            track_id: track.id,
                            error: format!("Не удалось прочитать файл с диска: {err}"),
                        },
                        Err(err) => InternalMsg::FetchFailed {
                            seq,
                            track_id: track.id,
                            error: format!("Ошибка чтения локального файла: {err}"),
                        },
                    },
                    None => InternalMsg::FetchFailed {
                        seq,
                        track_id: track.id,
                        error: "Локальный файл не найден в списке".into(),
                    },
                };
                let _ = tx.send(event).await;
            });
            self.active_fetch_task = Some(handle);
            return;
        }
        let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
            return;
        };
        let seq = self.active_fetch_seq;
        let web_mode = self.is_web_free_mode();
        let quality = self.settings.quality;
        let cache_generation = self.cache_generation;
        let disk_cache = self.disk_cache.clone();
        let disk_key = AudioCacheKey::new(uid, &track.id, quality);
        let disk_generation = disk_cache.generation();
        let tx = internal_tx.clone();
        let offline = self.offline.clone();
        let check_offline = !web_mode && failed_local.is_none() && offline.contains(uid, &track.id);
        let cached_bytes = (!web_mode && failed_local.is_none())
            .then(|| self.cache.get(&track.id))
            .flatten();

        let handle = tokio::spawn(async move {
            let bytes = async {
                if web_mode {
                    if track.available == Some(false) {
                        return Err(ApiError::WebTrackUnavailable);
                    }
                    let stream = api.get_web_stream_info(&track.id).await?;
                    let bytes: Arc<[u8]> = Arc::from(api.download_audio_bytes(&stream.url).await?);
                    let format = detect_stream_format(
                        &track.id,
                        &bytes,
                        Some(&stream.codec),
                        stream.bitrate_kbps,
                        track.duration_ms,
                    );
                    return Ok((bytes, AudioOrigin::Web, false, format));
                }
                if check_offline {
                    let id = track.id.clone();
                    if let Ok(Some(bytes)) =
                        tokio::task::spawn_blocking(move || offline.read(uid, &id)).await
                    {
                        let format = detect_stream_format(
                            &track.id,
                            &bytes,
                            None,
                            None,
                            track.duration_ms,
                        );
                        return Ok((bytes, AudioOrigin::Offline, false, format));
                    }
                }
                if let Some(bytes) = cached_bytes {
                    let format = detect_stream_format(
                        &track.id,
                        &bytes,
                        None,
                        None,
                        track.duration_ms,
                    );
                    return Ok((bytes, AudioOrigin::Other, false, format));
                }
                if let Some(failed) =
                    failed_local.filter(|audio| audio.origin == AudioOrigin::DiskCache)
                {
                    if let Err(error) = disk_cache
                        .remove(failed.disk_key, failed.disk_generation)
                        .await
                    {
                        warn!("не удалось удалить повреждённый файл кэша: {error}");
                    }
                } else if let Some(bytes) = disk_cache
                    .read(disk_key.clone())
                    .await
                    .inspect_err(|error| warn!("не удалось прочитать кэш аудио: {error}"))
                    .ok()
                    .flatten()
                {
                    let format = detect_stream_format(
                        &track.id,
                        &bytes,
                        None,
                        None,
                        track.duration_ms,
                    );
                    return Ok((bytes, AudioOrigin::DiskCache, false, format));
                }
                let started = Instant::now();
                let stream = api.get_stream_info(&track.id, quality).await?;
                let (bytes, streamed) = api
                    .download_for_playback(&stream, |buffer| {
                        tx.try_send(InternalMsg::FlacBuffered {
                            seq,
                            track_id: track.id.clone(),
                            buffer,
                        })
                        .is_ok()
                    })
                    .await?;
                let format = detect_stream_format(
                    &track.id,
                    &bytes,
                    Some(&stream.codec),
                    stream.bitrate_kbps,
                    track.duration_ms,
                );
                info!(
                    codec = %stream.codec,
                    download_ms = started.elapsed().as_millis() as u64,
                    bytes = bytes.len(),
                    streamed,
                    "загрузка сетевого трека завершена"
                );
                Ok::<_, ApiError>((bytes, AudioOrigin::Other, streamed, format))
            }
            .await;
            let event = match bytes {
                Ok((bytes, origin, streamed, format)) => InternalMsg::AudioFetched {
                    seq,
                    cache_generation,
                    track,
                    streamed,
                    audio: TrackAudio {
                        bytes,
                        disk_key,
                        disk_generation,
                        origin,
                        format,
                    },
                },
                Err(error) => InternalMsg::FetchFailed {
                    seq,
                    track_id: track.id,
                    error: if web_mode && error.is_web_access_limited() {
                        WEB_TRACK_UNAVAILABLE.into()
                    } else {
                        error.to_string()
                    },
                },
            };
            let _ = tx.send(event).await;
        });
        self.active_fetch_task = Some(handle);
    }

    fn play_fetched_track(&mut self, track: Track, audio: TrackAudio) {
        self.buffered_flac_active = false;
        let command = AudioCommand::LoadAndPlay {
            playback_id: self.active_fetch_seq,
            track_id: track.id,
            bytes: audio.bytes.clone(),
            start_paused: !self.play_when_ready,
            start_position: self.position,
            duration_hint: track.duration_ms.map(Duration::from_millis),
        };
        match self.audio.send(command) {
            Ok(()) => {
                self.audio_load_sent = true;
                let format = audio.format.clone();
                self.current_stream_format = Some(format.clone());
                self.pending_disk_record = (audio.origin != AudioOrigin::Web).then_some(audio);
                let _ = self.ui_tx.send(EngineEvent::StreamFormat(format));
            }
            Err(err) => {
                self.phase = PlaybackPhase::Error;
                self.emit_playback();
                self.emit_err(err.to_string());
            }
        }
    }

    fn record_audio(&self, audio: TrackAudio, validate: Option<Track>) {
        if audio.origin != AudioOrigin::Other {
            return;
        }
        let disk_cache = self.disk_cache.clone();
        tokio::spawn(async move {
            if let Some(track) = validate {
                let bytes = audio.bytes.clone();
                if !tokio::task::spawn_blocking(move || is_full_track(&track, bytes))
                    .await
                    .unwrap_or(false)
                {
                    return;
                }
            }
            if let Err(error) = disk_cache
                .record(audio.disk_key, audio.disk_generation, audio.bytes)
                .await
            {
                warn!("не удалось обновить кэш аудио: {error}");
            }
        });
    }

    fn clear_preload(&mut self) {
        self.preloaded = None;
        self.preloading_track_id = None;
        self.next_prefetch_at = None;
        let _ = self.audio.send(AudioCommand::ClearPreload);
    }

    fn refresh_preload(&mut self, internal_tx: &mpsc::Sender<InternalMsg>) {
        let desired_id = self
            .queue
            .peek_next(self.wave_active)
            .map(|track| track.id.clone());
        if let Some(ref preloaded) = self.preloaded
            && desired_id.as_deref() != Some(preloaded.track.id.as_str())
        {
            self.clear_preload();
        } else if desired_id.is_none() {
            self.clear_preload();
            return;
        } else if self.preloading_track_id.is_some()
            && self.preloading_track_id != desired_id
        {
            self.preloading_track_id = None;
            self.next_prefetch_at = None;
        }
        if self.phase == PlaybackPhase::Playing {
            self.schedule_next_prefetch(self.position, internal_tx);
        }
    }

    fn schedule_next_prefetch(
        &mut self,
        position: Duration,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        if self.phase != PlaybackPhase::Playing {
            self.next_prefetch_at = None;
            return;
        }
        let Some(next_track) = self.queue.peek_next(self.wave_active) else {
            self.next_prefetch_at = None;
            return;
        };
        if self
            .preloaded
            .as_ref()
            .is_some_and(|p| p.track.id == next_track.id)
            || self.preloading_track_id.as_deref() == Some(next_track.id.as_str())
        {
            self.next_prefetch_at = None;
            return;
        }
        let near_end = self
            .queue
            .current()
            .and_then(|t| t.duration_ms)
            .is_some_and(|ms| {
                Duration::from_millis(ms).saturating_sub(position) <= Duration::from_secs(20)
            });
        let delay_threshold = Duration::from_secs(4);
        if near_end || position >= delay_threshold {
            self.next_prefetch_at = None;
            self.maybe_prefetch_next(internal_tx);
        } else {
            let speed = f64::from(self.settings.playback_speed.max(0.5));
            let remaining_delay = delay_threshold.saturating_sub(position).div_f64(speed);
            self.next_prefetch_at = Some(tokio::time::Instant::now() + remaining_delay);
        }
    }

    fn install_preloaded_next(&mut self, track: Track, audio: TrackAudio) {
        if self
            .queue
            .peek_next(self.wave_active)
            .is_none_or(|next| next.id != track.id)
        {
            return;
        }
        if self
            .preloaded
            .as_ref()
            .is_some_and(|item| item.track.id == track.id)
        {
            return;
        }
        let playback_id = self.allocate_playback_id();
        let bytes = audio.bytes.clone();
        let format = audio.format.clone();
        let duration_hint = track.duration_ms.map(Duration::from_millis);
        let pending_disk_record = (audio.origin == AudioOrigin::Other).then_some(audio);
        if self
            .audio
            .send(AudioCommand::PreloadNext {
                playback_id,
                track_id: track.id.clone(),
                bytes,
                duration_hint,
            })
            .is_ok()
        {
            self.preloaded = Some(PreloadedNext {
                playback_id,
                track,
                format,
                pending_disk_record,
            });
        }
    }

    fn maybe_prefetch_next(&mut self, internal_tx: &mpsc::Sender<InternalMsg>) {
        let Some(next_track) = self.queue.peek_next(self.wave_active).cloned() else {
            return;
        };
        if next_track.id.starts_with("local:") {
            if self
                .preloaded
                .as_ref()
                .is_some_and(|p| p.track.id == next_track.id)
                || self.preloading_track_id.as_deref() == Some(next_track.id.as_str())
            {
                return;
            }
            let Some(local_path) = self.local_files.path_for(&next_track.id) else {
                return;
            };
            let track_id = next_track.id.clone();
            self.preloading_track_id = Some(track_id.clone());
            let cache_generation = self.cache_generation;
            let disk_key =
                AudioCacheKey::new(self.uid.unwrap_or(0), &track_id, self.settings.quality);
            let disk_generation = self.disk_cache.generation();
            let tx = internal_tx.clone();
            let id_for_task = track_id.clone();
            let task = tokio::spawn(async move {
                let loaded = tokio::task::spawn_blocking(move || std::fs::read(&local_path))
                    .await
                    .ok()
                    .and_then(Result::ok)
                    .map(|raw| {
                        let bytes: Arc<[u8]> = Arc::from(raw);
                        let format = detect_stream_format(
                            &id_for_task,
                            &bytes,
                            None,
                            None,
                            next_track.duration_ms,
                        );
                        TrackAudio {
                            bytes,
                            disk_key,
                            disk_generation,
                            origin: AudioOrigin::Offline,
                            format,
                        }
                    });
                let _ = tx
                    .send(InternalMsg::PrefetchReady {
                        cache_generation,
                        track: next_track,
                        audio: loaded,
                    })
                    .await;
            });
            self.cache.in_flight.insert(track_id, task);
            return;
        }
        let (Some(api), Some(uid)) = (self.api.clone(), self.uid) else {
            return;
        };
        if self
            .preloaded
            .as_ref()
            .is_some_and(|p| p.track.id == next_track.id)
        {
            return;
        }
        if self.preloading_track_id.as_deref() == Some(next_track.id.as_str()) {
            return;
        }
        let web_mode = self.is_web_free_mode();
        if !web_mode
            && let Some(bytes) = self.cache.get(&next_track.id)
        {
            let format = detect_stream_format(
                &next_track.id,
                &bytes,
                None,
                None,
                next_track.duration_ms,
            );
            let audio = TrackAudio {
                bytes,
                disk_key: AudioCacheKey::new(uid, &next_track.id, self.settings.quality),
                disk_generation: self.disk_cache.generation(),
                origin: AudioOrigin::DiskCache,
                format,
            };
            self.install_preloaded_next(next_track, audio);
            return;
        }
        if self.cache.in_flight.contains_key(&next_track.id) {
            self.preloading_track_id = Some(next_track.id);
            return;
        }
        let track_id = next_track.id.clone();
        self.preloading_track_id = Some(track_id.clone());
        let quality = self.settings.quality;
        let cache_generation = self.cache_generation;
        let disk_cache = self.disk_cache.clone();
        let disk_key = AudioCacheKey::new(uid, &track_id, quality);
        let disk_generation = disk_cache.generation();
        let offline = self.offline.clone();
        let check_offline = !web_mode
            && self
                .account
                .as_ref()
                .is_some_and(|account| account.has_plus)
            && offline.contains(uid, &track_id);
        let tx = internal_tx.clone();
        let prefetch_track = next_track.clone();
        let task = tokio::spawn(async move {
            let loaded = async {
                if web_mode {
                    if prefetch_track.available == Some(false) {
                        return None;
                    }
                    let stream = api.get_web_stream_info(&track_id).await.ok()?;
                    let bytes: Arc<[u8]> = Arc::from(api.download_audio_bytes(&stream.url).await.ok()?);
                    let format = detect_stream_format(
                        &track_id,
                        &bytes,
                        Some(&stream.codec),
                        stream.bitrate_kbps,
                        prefetch_track.duration_ms,
                    );
                    return Some(TrackAudio {
                        bytes,
                        disk_key,
                        disk_generation,
                        origin: AudioOrigin::Web,
                        format,
                    });
                }
                if check_offline {
                    let id = track_id.clone();
                    if let Ok(Some(bytes)) =
                        tokio::task::spawn_blocking(move || offline.read(uid, &id)).await
                    {
                        let format = detect_stream_format(
                            &track_id,
                            &bytes,
                            None,
                            None,
                            prefetch_track.duration_ms,
                        );
                        return Some(TrackAudio {
                            bytes,
                            disk_key,
                            disk_generation,
                            origin: AudioOrigin::Offline,
                            format,
                        });
                    }
                }
                if let Ok(Some(bytes)) = disk_cache.read(disk_key.clone()).await {
                    let format = detect_stream_format(
                        &track_id,
                        &bytes,
                        None,
                        None,
                        prefetch_track.duration_ms,
                    );
                    return Some(TrackAudio {
                        bytes,
                        disk_key,
                        disk_generation,
                        origin: AudioOrigin::DiskCache,
                        format,
                    });
                }
                download_track(&api, &prefetch_track, quality)
                    .await
                    .ok()
                    .map(|(bytes, format)| TrackAudio {
                        bytes,
                        disk_key,
                        disk_generation,
                        origin: AudioOrigin::Other,
                        format,
                    })
            }
            .await;
            let _ = tx
                .send(InternalMsg::PrefetchReady {
                    cache_generation,
                    track: prefetch_track,
                    audio: loaded,
                })
                .await;
        });
        self.cache.in_flight.insert(next_track.id, task);
    }

    fn set_wave_active(&mut self, active: bool) {
        if self.wave_active != active {
            self.mark_session_dirty();
        }
        if !active {
            self.wave_station = None;
            self.cancel_wave_start();
            self.reset_wave_session();
        }
        self.wave_active = active;
        let request_id = self.wave_settings_request_id.take();
        self.emit_wave_state(request_id);
    }

    fn emit_wave_state(&self, request_id: Option<u64>) {
        let _ = self.ui_tx.send(EngineEvent::WaveState {
            active: self.wave_active,
            filters: self.wave_filters.clone(),
            station: self.wave_station.clone(),
            request_id,
        });
    }

    fn cancel_wave_start(&mut self) {
        if let Some(task) = self.wave_start_task.take() {
            task.abort();
        }
        self.wave_start_request.fetch_add(1, Ordering::Relaxed);
    }

    fn cancel_wave_refill(&mut self) {
        if let Some(task) = self.wave_refill_task.take() {
            task.abort();
        }
    }

    fn reset_wave_session(&mut self) {
        self.cancel_wave_refill();
        self.wave_session = WaveSession {
            generation: self.wave_session.generation.wrapping_add(1),
            ..WaveSession::default()
        };
        self.wave_cursor = None;
        self.wave_track_batches.clear();
    }

    fn start_wave_request(
        &mut self,
        settings: Option<(WaveFilters, u64)>,
        station: Option<(WaveStation, u64)>,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        let request_id = station
            .as_ref()
            .map(|(_, id)| *id)
            .or_else(|| settings.as_ref().map(|(_, id)| *id));
        let station = station.map(|(station, _)| station);
        let Some(api) = self.api.clone() else {
            self.emit_wave_state(request_id);
            self.emit_err("Сначала выполните авторизацию");
            return;
        };
        self.cancel_catalog_request(CatalogSlot::Autoplay);
        self.cancel_wave_start();
        self.cancel_wave_refill();
        // Не принимаем ответ уже отменённой дозагрузки, даже если он успел попасть в канал.
        self.wave_session.generation = self.wave_session.generation.wrapping_add(1);
        let request = self.wave_start_request.load(Ordering::Relaxed);
        self.wave_settings_request_id = request_id;
        let station_id = station
            .as_ref()
            .and_then(|station| match station.seeds.as_slice() {
                [seed] => Some(seed.clone()),
                _ => None,
            });
        let should_write_settings =
            station.is_none() || station_id.as_deref() == Some("user:onyourwave");
        let settings_written = settings
            .filter(|_| should_write_settings)
            .map(|(filters, _)| {
                let station_id = station_id.unwrap_or_else(|| "user:onyourwave".into());
                let (done, written) = oneshot::channel();
                let previous = self.wave_settings_write.take();
                let generation = Arc::clone(&self.wave_start_request);
                let account_generation = self.account_generation;
                let api = Arc::clone(&api);
                let tx = internal_tx.clone();
                // Дожидаемся уже отправленной записи, чтобы старый запрос не перезаписал новые фильтры.
                self.wave_settings_write = Some(tokio::spawn(async move {
                    if let Some(previous) = previous {
                        let _ = previous.await;
                    }
                    if generation.load(Ordering::Relaxed) != request {
                        return;
                    }
                    let result = api
                        .set_wave_settings(&station_id, &filters, filters.activity.is_none())
                        .await
                        .map_err(|error| error.to_string());
                    if result.is_ok() {
                        let _ = tx
                            .send(InternalMsg::WaveSettingsWritten {
                                filters,
                                account_generation,
                            })
                            .await;
                    }
                    let _ = done.send(result);
                }));
                written
            });
        let tx = internal_tx.clone();
        let web_mode = self.is_web_free_mode();
        self.wave_start_task = Some(tokio::spawn(async move {
            let result = async {
                if let Some(written) = settings_written {
                    written.await.map_err(|error| error.to_string())??;
                }
                let started = match &station {
                    Some(wave) => api.get_pinned_wave_tracks(wave, None, None, &[]).await,
                    None => api.get_wave_tracks(None).await,
                };
                started.map_err(|error| {
                    if web_mode && error.is_web_access_limited() {
                        WEB_WAVE_LIMIT.into()
                    } else {
                        error.to_string()
                    }
                })
            }
            .await;
            let _ = tx
                .send(InternalMsg::WaveStarted {
                    request,
                    station,
                    result,
                })
                .await;
        }));
    }

    fn maybe_refill_wave(&mut self, internal_tx: &mpsc::Sender<InternalMsg>) {
        if !self.wave_active
            || self.wave_start_task.is_some()
            || self.wave_refill_task.is_some()
            || self.queue.remaining_after_current() > 2
        {
            return;
        }
        let Some(api) = self.api.clone() else {
            return;
        };
        let cursor = self.wave_cursor.clone();
        let session = self.wave_session.clone();
        let station = self.wave_station.clone();
        let received: Vec<_> = if session.radio_session_id.is_some() {
            let tracks = self.queue.tracks();
            tracks[tracks.len().saturating_sub(100)..]
                .iter()
                .map(|track| track.id.clone())
                .collect()
        } else {
            Vec::new()
        };
        let web_mode = self.is_web_free_mode();
        let tx = internal_tx.clone();
        self.wave_refill_task = Some(tokio::spawn(async move {
            let result = match &station {
                Some(wave) => {
                    api.get_pinned_wave_tracks(
                        wave,
                        session.radio_session_id.as_deref(),
                        cursor.as_deref(),
                        &received,
                    )
                    .await
                }
                None => api.get_wave_tracks(cursor.as_deref()).await,
            }
            .map_err(|error| {
                if web_mode && error.is_web_access_limited() {
                    WEB_WAVE_LIMIT.into()
                } else {
                    error.to_string()
                }
            });
            let _ = tx
                .send(InternalMsg::WaveBatchReady { session, result })
                .await;
        }));
    }

    fn append_wave_batch(&mut self, response: RotorTracksResponse) -> usize {
        let tracks: Vec<Track> = response
            .sequence
            .into_iter()
            .filter_map(crate::api::models::RotorSequenceItem::into_track)
            .filter(|track| !track.id.is_empty())
            .collect();
        if let Some(last) = tracks.last() {
            self.wave_cursor = Some(last.feedback_id());
        }
        if let Some(session) = response.radio_session_id {
            self.wave_session.radio_session_id = Some(session);
        }
        self.wave_session.batch_id = response.batch_id;
        let added = self.queue.append_unique_tracks(tracks);
        if added != 0 {
            self.mark_session_dirty();
        }
        if let Some(batch_id) = &self.wave_session.batch_id {
            let tracks = self.queue.tracks();
            for track in &tracks[tracks.len() - added..] {
                self.wave_track_batches
                    .insert(track.id.clone(), batch_id.clone());
            }
        }
        added
    }

    fn begin_web_wave_skip(&mut self, internal_tx: &mpsc::Sender<InternalMsg>) -> bool {
        if matches!(
            self.phase,
            PlaybackPhase::Idle | PlaybackPhase::WaitingForWave
        ) {
            return false;
        }
        if self.web_skip_pending.is_some() {
            return true;
        }
        let (Some(api), Some(track)) = (self.api.clone(), self.queue.current()) else {
            return false;
        };
        let seq = self.active_fetch_seq;
        let track_id = track.feedback_id();
        let batch = self.wave_track_batches.get(&track.id).cloned();
        let played = self.position.as_secs_f64();
        let tx = internal_tx.clone();
        self.web_skip_pending = Some(seq);
        let (station, session) = self.wave_feedback_target();
        tokio::spawn(async move {
            let result = api
                .send_wave_feedback(
                    &station,
                    session.as_deref(),
                    "skip",
                    batch.as_deref(),
                    Some(&track_id),
                    Some(played),
                )
                .await;
            let _ = tx.send(InternalMsg::WebWaveSkip { seq, result }).await;
        });
        true
    }

    fn send_track_feedback(&self, event: &'static str, track: &Track, played: Option<f64>) {
        if track.id.starts_with("local:") {
            return;
        }
        if self.wave_active {
            let batch = self.wave_track_batches.get(&track.id).cloned();
            self.send_wave_feedback(event, batch, Some(track.feedback_id()), played);
        }
    }

    fn wave_feedback_target(&self) -> (String, Option<String>) {
        let station = self
            .wave_station
            .as_ref()
            .and_then(|station| station.seeds.first())
            .cloned();
        (
            station.unwrap_or_else(|| "user:onyourwave".into()),
            self.wave_session.radio_session_id.clone(),
        )
    }

    fn send_wave_feedback(
        &self,
        event: &'static str,
        batch: Option<String>,
        track: Option<String>,
        played: Option<f64>,
    ) {
        let Some(api) = self.api.clone() else {
            return;
        };
        let (station, session) = self.wave_feedback_target();
        tokio::spawn(async move {
            if let Err(err) = api
                .send_wave_feedback(
                    &station,
                    session.as_deref(),
                    event,
                    batch.as_deref(),
                    track.as_deref(),
                    played,
                )
                .await
            {
                debug!("не удалось отправить {event} для Моей волны: {err}");
            }
        });
    }

    fn reset_scrobble(&mut self) {
        self.scrobble_track_id = None;
        self.scrobble_started_at = 0;
        self.scrobble_accumulated = Duration::ZERO;
        self.scrobble_last_tick_at = None;
        self.scrobble_submitted = false;
    }

    fn tick_scrobble(&mut self) {
        let now = Instant::now();
        if let Some(prev) = self.scrobble_last_tick_at.replace(now) {
            let delta = now
                .saturating_duration_since(prev)
                .min(Duration::from_secs(3));
            self.scrobble_accumulated = self.scrobble_accumulated.saturating_add(delta);
        }
        if self.scrobble_submitted {
            return;
        }
        let Some(track) = self.queue.current() else {
            return;
        };
        if self.scrobble_track_id.as_deref() != Some(track.id.as_str()) {
            return;
        }
        let duration_ms = track.duration_ms.unwrap_or(0);
        if duration_ms < 30_000 {
            return;
        }
        let threshold_ms = (duration_ms / 2).min(240_000);
        if (self.scrobble_accumulated.as_millis() as u64) < threshold_ms {
            return;
        }
        self.scrobble_submitted = true;
        let cfg = self.settings.scrobbler.clone();
        if (!cfg.listenbrainz_enabled || cfg.listenbrainz_token.trim().is_empty())
            && !cfg.lastfm_ready()
        {
            return;
        }
        let http = self.scrobble_http.clone();
        let track_clone = track.clone();
        let started_at = self.scrobble_started_at;
        tokio::spawn(async move {
            scrobbler::submit_scrobble(&http, &cfg, &track_clone, started_at).await;
        });
    }

    fn report_track_started(&mut self) {
        if !self.track_started {
            self.track_started = true;
            if let Some(track) = self.queue.current().cloned() {
                self.send_track_feedback("trackStarted", &track, None);
                let now_unix = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                self.scrobble_track_id = Some(track.id.clone());
                self.scrobble_started_at = now_unix;
                self.scrobble_accumulated = Duration::ZERO;
                self.scrobble_last_tick_at = Some(Instant::now());
                self.scrobble_submitted = false;
                let cfg = self.settings.scrobbler.clone();
                if (cfg.listenbrainz_enabled && !cfg.listenbrainz_token.trim().is_empty())
                    || cfg.lastfm_ready()
                {
                    let http = self.scrobble_http.clone();
                    tokio::spawn(async move {
                        scrobbler::submit_now_playing(&http, &cfg, &track).await;
                    });
                }
            }
        }
    }

    async fn handle_internal_msg(
        &mut self,
        msg: InternalMsg,
        internal_tx: &mpsc::Sender<InternalMsg>,
    ) {
        match msg {
            InternalMsg::OfflinePlaylistReady {
                owner,
                kind,
                uid,
                job_id,
                result,
                reply,
            } => {
                if self.uid != Some(uid)
                    || !self
                        .offline_playlist_job
                        .as_ref()
                        .is_some_and(|(active, _)| *active == job_id)
                {
                    let _ = reply.send(Err("Загрузка отменена".into()));
                    return;
                }
                self.offline_playlist_job = None;
                let result = match result {
                    Ok((playlist, cover)) => {
                        let store = self.offline.clone();
                        tokio::task::spawn_blocking(move || {
                            store.save_playlist(uid, owner, kind, playlist, cover)
                        })
                        .await
                        .map_err(|error| error.to_string())
                        .and_then(|result| {
                            result
                                .map_err(|error| format!("Не удалось сохранить плейлист: {error}"))
                        })
                        .and_then(|()| self.offline_library(uid))
                    }
                    Err(error) => Err(error),
                };
                let _ = reply.send(result);
            }
            InternalMsg::OfflineDownloadReady {
                uid,
                track_id,
                job_id,
                result,
                reply,
            } => {
                if self.uid != Some(uid)
                    || !self
                        .offline_jobs
                        .get(&track_id)
                        .is_some_and(|(active, _)| *active == job_id)
                {
                    let _ = reply.send(Err("Загрузка отменена".into()));
                    return;
                }
                self.offline_jobs.remove(&track_id);
                let result = match result {
                    Ok(download) => {
                        let _ = self.ui_tx.send(EngineEvent::OfflineDownloadProgress {
                            uid,
                            track_id: track_id.clone(),
                            stage: "saving",
                        });
                        let store = self.offline.clone();
                        tokio::task::spawn_blocking(move || {
                            store.insert(
                                uid,
                                download.track,
                                download.quality,
                                &download.audio,
                                download.cover,
                            )
                        })
                        .await
                        .map_err(|error| error.to_string())
                        .and_then(|result| {
                            result.map_err(|error| format!("Не удалось сохранить трек: {error}"))
                        })
                    }
                    Err(error) => Err(error),
                };
                let stage = if result.is_ok() {
                    "completed"
                } else {
                    "failed"
                };
                let _ = self.ui_tx.send(EngineEvent::OfflineDownloadProgress {
                    uid,
                    track_id,
                    stage,
                });
                let _ = reply.send(result);
            }
            InternalMsg::CatalogPreview {
                slot,
                request_id,
                event,
            } => {
                if self
                    .catalog
                    .get(&slot)
                    .is_some_and(|job| job.request_id == request_id)
                {
                    let _ = self.ui_tx.send(event);
                }
            }
            InternalMsg::CatalogReady {
                slot,
                request_id,
                event,
            } => {
                let Some(job) = self
                    .catalog
                    .get_mut(&slot)
                    .filter(|job| job.request_id == request_id)
                else {
                    return;
                };
                job.event = Some(event.clone());
                if let EngineEvent::LandingLoaded { feed, .. } = &event {
                    self.landing_cache = Some((Instant::now(), feed.clone()));
                }
                if slot == CatalogSlot::Autoplay
                    && let EngineEvent::ViewTracksLoaded { tracks, .. } = &event
                    && !tracks.is_empty()
                {
                    self.set_wave_active(false);
                    self.queue.set_tracks(tracks.clone(), Some(0));
                    self.start_current_track(internal_tx);
                }
                if let EngineEvent::ViewTracksLoaded { source, tracks, .. } = &event
                    && source == "liked"
                {
                    self.liked_track_ids = tracks.iter().map(|t| t.id.clone()).collect();
                    if self.queue.current().is_some() {
                        self.emit_playback();
                    }
                }
                let _ = self.ui_tx.send(event);
            }
            InternalMsg::PlaylistChanged {
                account_generation,
                uid,
                kind,
                result,
            } => {
                if account_generation != self.account_generation {
                    return;
                }
                match result {
                    Ok(()) => {
                        let _ = self
                            .ui_tx
                            .send(EngineEvent::PlaylistTracksChanged { uid, kind });
                        let _ = self
                            .ui_tx
                            .send(EngineEvent::Info("Трек добавлен в плейлист".to_owned()));
                        if let Some(job) = self.catalog.get(&CatalogSlot::Playlists) {
                            self.start_catalog_request(
                                job.request_id,
                                CatalogRequest::Playlists,
                                internal_tx,
                            );
                        }
                    }
                    Err(message) => self.emit_err(message),
                }
            }
            InternalMsg::LocalFilesProbed {
                entries,
                first_error,
                reply,
            } => {
                if entries.is_empty() {
                    let msg = first_error.unwrap_or_else(|| {
                        "Не найдено поддерживаемых аудиофайлов (MP3, FLAC, M4A, AAC)".into()
                    });
                    let _ = reply.send(Err(msg));
                } else {
                    self.local_files.upsert_entries(entries);
                    let tracks = self.local_files.tracks();
                    let _ = self
                        .ui_tx
                        .send(EngineEvent::LocalFilesUpdated(tracks.clone()));
                    if let Some(err) = first_error {
                        let _ = self.ui_tx.send(EngineEvent::Info(format!(
                            "Часть файлов пропущена: {err}"
                        )));
                    }
                    let _ = reply.send(Ok(tracks));
                }
            }
            InternalMsg::DislikeSaved {
                account_generation,
                track_id,
                result,
            } => {
                if account_generation != self.account_generation {
                    return;
                }
                match result {
                    Ok(()) => {
                        self.liked_track_ids.remove(&track_id);
                        let _ = self.ui_tx.send(EngineEvent::TrackLikeUpdated {
                            track_id,
                            liked: false,
                        });
                        let _ = self
                            .ui_tx
                            .send(EngineEvent::Info("Дизлайк сохранён".into()));
                    }
                    Err(error) => self.emit_err(error),
                }
            }
            InternalMsg::TrackLikeToggled {
                account_generation,
                track_id,
                liked,
                result,
            } => {
                if account_generation != self.account_generation {
                    return;
                }
                match result {
                    Ok(()) => {
                        if liked {
                            self.liked_track_ids.insert(track_id.clone());
                        } else {
                            self.liked_track_ids.remove(&track_id);
                        }
                        let _ = self
                            .ui_tx
                            .send(EngineEvent::TrackLikeUpdated { track_id, liked });
                    }
                    Err(error) => self.emit_err(error),
                }
            }
            InternalMsg::AudioFetched {
                seq,
                cache_generation,
                track,
                audio,
                streamed,
            } => {
                if seq != self.active_fetch_seq {
                    return;
                }
                if cache_generation == self.cache_generation
                    && matches!(audio.origin, AudioOrigin::DiskCache | AudioOrigin::Other)
                {
                    self.cache.insert(track.id.clone(), audio.bytes.clone());
                }
                self.active_fetch_task = None;
                if streamed && !self.buffered_flac_failed {
                    let format = audio.format.clone();
                    self.current_stream_format = Some(format.clone());
                    let _ = self.ui_tx.send(EngineEvent::StreamFormat(format));
                    if audio.origin == AudioOrigin::Other {
                        self.record_audio(audio.clone(), Some(track));
                    }
                    self.buffered_audio = Some(audio);
                    return;
                }
                self.buffered_flac_failed = false;
                self.play_fetched_track(track, audio);
            }
            InternalMsg::FlacBuffered {
                seq,
                track_id,
                buffer,
            } => {
                if seq != self.active_fetch_seq {
                    return;
                }
                let duration_hint = self
                    .queue
                    .current()
                    .filter(|t| t.id == track_id)
                    .and_then(|t| t.duration_ms)
                    .map(Duration::from_millis);
                self.audio_load_sent = self
                    .audio
                    .send(AudioCommand::LoadBufferedFlac {
                        playback_id: seq,
                        track_id: track_id.clone(),
                        buffer,
                        start_paused: !self.play_when_ready,
                        start_position: self.position,
                        duration_hint,
                    })
                    .is_ok();
                if self.audio_load_sent {
                    let format = StreamFormat {
                        track_id,
                        codec: "FLAC".to_owned(),
                        bitrate_kbps: None,
                        lossless: true,
                    };
                    self.current_stream_format = Some(format.clone());
                    let _ = self.ui_tx.send(EngineEvent::StreamFormat(format));
                }
                self.buffered_flac_failed = !self.audio_load_sent;
                self.buffered_flac_active = self.audio_load_sent;
            }
            InternalMsg::PrefetchReady {
                cache_generation,
                track,
                audio,
            } => {
                if cache_generation == self.cache_generation {
                    self.cache.in_flight.remove(&track.id);
                    if self.preloading_track_id.as_deref() == Some(track.id.as_str()) {
                        self.preloading_track_id = None;
                    }
                    if let Some(audio) = audio {
                        if matches!(audio.origin, AudioOrigin::DiskCache | AudioOrigin::Other) {
                            self.cache.insert(track.id.clone(), audio.bytes.clone());
                        }
                        self.install_preloaded_next(track, audio);
                    }
                }
            }
            InternalMsg::WaveSettingsWritten {
                filters,
                account_generation,
            } => {
                if account_generation == self.account_generation {
                    self.wave_filters = filters;
                    if self.wave_active {
                        self.mark_session_dirty();
                    }
                }
            }
            InternalMsg::WaveStarted {
                request,
                station,
                result,
            } => {
                if request != self.wave_start_request.load(Ordering::Relaxed) {
                    return;
                }
                self.wave_start_task = None;
                match result.and_then(|response| {
                    if station.is_some()
                        && response
                            .sequence
                            .iter()
                            .all(|item| item.track.as_ref().is_none_or(|track| track.id.is_empty()))
                    {
                        return Err("Станция пока не вернула треки".into());
                    }
                    Ok(response)
                }) {
                    Ok(response) => {
                        self.reset_wave_session();
                        if let Some(station) = &station {
                            self.wave_filters = station.filters.clone().unwrap_or_default();
                        }
                        self.wave_station = station;
                        self.set_wave_active(true);
                        self.resume_point = None;
                        self.queue.set_tracks(Vec::new(), None);
                        self.append_wave_batch(response);
                        self.play_when_ready = true;
                        self.send_wave_feedback(
                            "radioStarted",
                            self.wave_session.batch_id.clone(),
                            None,
                            None,
                        );
                        self.advance(false, internal_tx);
                    }
                    Err(message) => {
                        let request_id = self.wave_settings_request_id.take();
                        self.emit_wave_state(request_id);
                        if message == WEB_WAVE_LIMIT {
                            self.emit_err(message);
                        } else {
                            self.emit_err(format!("Не удалось запустить Мою волну: {message}"));
                        }
                    }
                }
            }
            InternalMsg::WaveBatchReady { session, result } => {
                if !self.wave_active || session != self.wave_session {
                    return;
                }
                self.wave_refill_task = None;
                match result {
                    Ok(response) => {
                        let added = self.append_wave_batch(response);
                        if added > 0 {
                            if self.phase == PlaybackPhase::WaitingForWave && self.play_when_ready {
                                self.advance(false, internal_tx);
                            } else {
                                self.emit_queue();
                                self.emit_playback();
                                self.refresh_preload(internal_tx);
                            }
                        } else if self.phase == PlaybackPhase::WaitingForWave {
                            if self.is_web_free_mode() {
                                self.set_wave_active(false);
                                self.stop_playback(PlaybackPhase::Idle);
                            }
                            self.emit_err("Моя волна пока не вернула новых треков");
                        }
                    }
                    Err(message) if message == WEB_WAVE_LIMIT => {
                        self.set_wave_active(false);
                        if self.phase == PlaybackPhase::WaitingForWave {
                            self.stop_playback(PlaybackPhase::Idle);
                        }
                        self.emit_err(message);
                    }
                    Err(message) if self.phase == PlaybackPhase::WaitingForWave => {
                        self.emit_err(format!("не удалось дозагрузить Мою волну: {message}"));
                    }
                    Err(message) => debug!("не удалось дозагрузить Мою волну: {message}"),
                }
            }
            InternalMsg::WebWaveSkip { seq, result } => {
                if self.web_skip_pending != Some(seq) {
                    return;
                }
                self.web_skip_pending = None;
                if !self.wave_active || !self.is_web_free_mode() || seq != self.active_fetch_seq {
                    return;
                }
                match result {
                    Ok(()) => {
                        self.play_when_ready = true;
                        self.advance(false, internal_tx);
                    }
                    Err(error) if error.is_web_access_limited() => self.emit_err(WEB_SKIP_LIMIT),
                    Err(error) => self.emit_err(format!("Не удалось пропустить трек: {error}")),
                }
            }
            InternalMsg::FetchFailed {
                seq,
                track_id,
                error,
            } => {
                if seq == self.active_fetch_seq {
                    self.active_fetch_task = None;
                    self.audio_load_sent = false;
                    let _ = self.audio.send(AudioCommand::Stop);
                    self.phase = PlaybackPhase::Error;
                    self.emit_playback();
                    error!("не удалось загрузить трек {track_id}: {error}");
                    self.sync_discord();
                    if error == WEB_TRACK_UNAVAILABLE {
                        self.emit_err(error);
                    } else {
                        self.emit_err(format!("Не удалось загрузить трек: {error}"));
                    }
                }
            }
        }
    }

    fn handle_player_event(&mut self, evt: PlayerEvent, internal_tx: &mpsc::Sender<InternalMsg>) {
        match evt {
            PlayerEvent::OutputUnavailable => {
                self.emit_err(
                    "Нет аудиоустройства. Воспроизведение продолжится после подключения.",
                );
            }
            PlayerEvent::BufferedFlacFailed { playback_id }
                if playback_id == self.active_fetch_seq && self.buffered_flac_active =>
            {
                self.buffered_flac_active = false;
                self.audio_load_sent = false;
                self.buffered_flac_failed = true;
                if let (Some(audio), Some(track)) =
                    (self.buffered_audio.take(), self.queue.current().cloned())
                {
                    self.play_fetched_track(track, audio);
                }
            }
            PlayerEvent::Loaded {
                playback_id,
                is_paused,
                position,
            } if playback_id == self.active_fetch_seq => {
                self.audio_load_sent = false;
                if let Some(started) = self.load_started_at.take() {
                    info!(
                        quality = ?self.settings.quality,
                        ready_ms = started.elapsed().as_millis() as u64,
                        paused = is_paused,
                        "трек готов к воспроизведению"
                    );
                }
                if let Some(audio) = self
                    .pending_disk_record
                    .take()
                    .filter(|audio| audio.origin == AudioOrigin::Other)
                {
                    self.record_audio(audio, None);
                }
                self.restoring_track = false;
                self.position = position;
                self.note_position();
                self.phase = if is_paused {
                    PlaybackPhase::Paused
                } else {
                    PlaybackPhase::Playing
                };
                if !is_paused {
                    self.report_track_started();
                }
                self.emit_playback();
                self.sync_discord();
                self.schedule_next_prefetch(position, internal_tx);
                self.maybe_refill_wave(internal_tx);
            }
            PlayerEvent::Crossfaded {
                outgoing_playback_id,
                new_playback_id,
                position,
                is_paused,
            } if outgoing_playback_id == self.active_fetch_seq => {
                self.tick_scrobble();
                if let Some(track) = self.queue.current().cloned() {
                    let played = track
                        .duration_ms
                        .map_or(self.position.as_secs_f64(), |ms| ms as f64 / 1000.0);
                    self.send_track_feedback("trackFinished", &track, Some(played));
                }
                let matched = self
                    .preloaded
                    .take()
                    .filter(|item| item.playback_id == new_playback_id);
                if self.queue.next(true, self.wave_active).is_none() {
                    self.emit_queue();
                    self.stop_playback(if self.wave_active {
                        PlaybackPhase::WaitingForWave
                    } else {
                        PlaybackPhase::Idle
                    });
                    self.maybe_refill_wave(internal_tx);
                    return;
                }
                if let Some(preloaded) = matched
                    && self
                        .queue
                        .current()
                        .is_some_and(|current| current.id == preloaded.track.id)
                {
                    if let Some(task) = self.active_fetch_task.take() {
                        task.abort();
                    }
                    self.active_fetch_seq = new_playback_id;
                    self.audio_load_sent = false;
                    self.buffered_flac_active = false;
                    self.buffered_flac_failed = false;
                    self.buffered_audio = None;
                    self.pending_disk_record = None;
                    self.load_started_at = None;
                    self.restoring_track = false;
                    self.track_started = false;
                    self.reset_scrobble();
                    self.web_skip_pending = None;
                    if let Some(audio) = preloaded
                        .pending_disk_record
                        .filter(|audio| audio.origin == AudioOrigin::Other)
                    {
                        self.record_audio(audio, None);
                    }
                    self.position = position;
                    self.note_position();
                    self.mark_session_dirty();
                    self.phase = if is_paused {
                        PlaybackPhase::Paused
                    } else {
                        PlaybackPhase::Playing
                    };
                    self.play_when_ready = !is_paused;
                    self.current_stream_format = Some(preloaded.format.clone());
                    if !is_paused {
                        self.report_track_started();
                    }
                    self.emit_queue();
                    self.emit_playback();
                    let _ = self.ui_tx.send(EngineEvent::StreamFormat(preloaded.format));
                    self.sync_discord();
                    self.schedule_next_prefetch(position, internal_tx);
                    self.maybe_refill_wave(internal_tx);
                } else {
                    self.start_current_track(internal_tx);
                }
            }
            PlayerEvent::Tick {
                playback_id,
                position,
                is_paused,
            } if playback_id == self.active_fetch_seq => {
                if !matches!(self.phase, PlaybackPhase::Playing | PlaybackPhase::Paused) {
                    return;
                }
                let previous_phase = self.phase;
                self.phase = if is_paused {
                    PlaybackPhase::Paused
                } else {
                    PlaybackPhase::Playing
                };
                self.position = position;
                self.note_position();
                if !is_paused {
                    self.report_track_started();
                    self.tick_scrobble();
                } else {
                    self.scrobble_last_tick_at = None;
                }
                if self.phase == previous_phase {
                    let _ = self.ui_tx.send(EngineEvent::PlaybackPosition(position));
                } else {
                    self.emit_playback();
                    if is_paused {
                        self.next_prefetch_at = None;
                    }
                }
                if !is_paused && self.next_prefetch_at.is_none() {
                    self.schedule_next_prefetch(position, internal_tx);
                }
                if !is_paused
                    && let (Some(a), Some(b)) = self.ab_loop
                    && b > a
                    && (position.as_millis() as u64) >= b
                    && self
                        .last_ab_seek_at
                        .is_none_or(|t| t.elapsed() >= Duration::from_millis(250))
                {
                    self.last_ab_seek_at = Some(Instant::now());
                    self.seek(Duration::from_millis(a));
                }
                self.sync_discord();
            }
            PlayerEvent::TrackEnded { playback_id } if playback_id == self.active_fetch_seq => {
                self.tick_scrobble();
                if let Some(track) = self.queue.current().cloned() {
                    let played = track
                        .duration_ms
                        .map_or(self.position.as_secs_f64(), |ms| ms as f64 / 1000.0);
                    self.send_track_feedback("trackFinished", &track, Some(played));
                }
                self.advance(true, internal_tx);
            }
            PlayerEvent::Error {
                playback_id,
                message,
            } if playback_id == self.active_fetch_seq => {
                self.audio_load_sent = false;
                let failed_audio = self
                    .pending_disk_record
                    .take()
                    .filter(|audio| audio.origin != AudioOrigin::Other);
                if let Some(track) = self.queue.current().cloned() {
                    self.cache.remove(&track.id);
                    if let Some(audio) = failed_audio {
                        self.fetch_track(track, internal_tx, Some(audio));
                        return;
                    }
                }
                self.phase = PlaybackPhase::Error;
                self.emit_playback();
                self.sync_discord();
                self.emit_err(message);
            }
            PlayerEvent::SeekFailed {
                playback_id,
                message,
            } if playback_id == self.active_fetch_seq => {
                self.emit_err(message);
            }
            _ => {}
        }
    }

    fn apply_discord_settings(&self) {
        self.settings.save();
        self.sync_discord();
        let _ = self
            .ui_tx
            .send(EngineEvent::SettingsUpdated(self.settings.clone()));
    }

    fn sync_discord(&self) {
        let preferences = self.settings.discord_preferences;
        let is_paused = self.phase == PlaybackPhase::Paused;
        let visible = preferences.shows_track(self.phase == PlaybackPhase::Playing, is_paused);
        let info = self
            .queue
            .current()
            .filter(|_| visible)
            .map(|track| TrackInfo {
                track_id: track.id.clone(),
                title: track.title.clone(),
                artist: track.artists_display(),
                album: track.primary_album().map(ToOwned::to_owned),
                cover_url: track
                    .raw_cover_uri()
                    .map(|uri| YandexMusicClient::format_cover_url(uri, Some(300)))
                    .filter(|s| !s.trim().is_empty()),
                duration: Duration::from_millis(track.duration_ms.unwrap_or(0)),
                position: self.position,
                is_paused,
                show_track_details: preferences.show_track_details,
            });
        self.discord.set_presence(
            preferences.enabled,
            self.settings.effective_discord_client_id(),
            info,
        );
    }

    fn emit_err(&self, msg: impl Into<String>) {
        let _ = self.ui_tx.send(EngineEvent::Error(msg.into()));
    }
}

#[cfg(test)]
mod offline_tests {
    use super::*;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn download_checks_current_subscription_before_accessing_audio() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = YandexMusicClient::with_test_endpoint(format!(
            "http://{}",
            listener.local_addr().unwrap()
        ));
        let server = tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let mut socket = BufReader::new(socket);
            let mut line = String::new();
            socket.read_line(&mut line).await.unwrap();
            assert!(line.starts_with("GET /account/status "));
            loop {
                line.clear();
                socket.read_line(&mut line).await.unwrap();
                if line == "\r\n" || line.is_empty() {
                    break;
                }
            }
            let body = r#"{"result":{"account":{"uid":7},"plus":{"hasPlus":false}}}"#;
            socket.write_all(format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()
            ).as_bytes()).await.unwrap();
        });
        let disk_cache = DiskAudioCache::new(None, 0);
        let result = fetch_offline_download(
            &client,
            7,
            "track",
            AudioQuality::Lossless,
            &disk_cache,
            |_| panic!("download cannot start without an active Plus subscription"),
        )
        .await;
        assert_eq!(result.err().as_deref(), Some(PLUS_REQUIRED));
        server.await.unwrap();
    }

    #[tokio::test]
    async fn session_writer_persists_position_without_rewriting_full_queue() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("session-writer-test-{}", uuid::Uuid::new_v4()));
        let session_path = dir.join("player-session.json");
        let pos_path = PlayerPosition::path_for_session(&session_path);
        let (writer, task) = SessionWriter::spawn_with_path(Some(session_path.clone()));

        let mut queue = PlayQueue::default();
        let track = |id: &str| Track {
            id: id.into(),
            title: id.into(),
            ..Track::default()
        };
        queue.set_tracks(vec![track("1"), track("2")], Some(1));
        let mut session = PlayerSession {
            uid: 7,
            epoch: 3,
            queue,
            position_ms: 1_000,
            wave: None,
        };

        writer.schedule_full(session.clone());
        writer.flush().await;
        let full_bytes = std::fs::read(&session_path).unwrap();
        assert!(!pos_path.exists());

        // Position ticks write only the lightweight file without altering player-session.json.
        writer.schedule_position(PlayerPosition {
            uid: 7,
            epoch: 3,
            index: Some(1),
            track_id: "2".into(),
            position_ms: 42_000,
        });
        writer.flush().await;
        assert!(pos_path.exists());
        assert_eq!(std::fs::read(&session_path).unwrap(), full_bytes);
        assert_eq!(
            PlayerSession::load_from(&session_path, 7)
                .unwrap()
                .position_ms,
            42_000
        );

        // Coalescing a position update with a queued full snapshot folds position into full.
        session.epoch = 4;
        writer.schedule_full(session);
        writer.schedule_position(PlayerPosition {
            uid: 7,
            epoch: 4,
            index: Some(1),
            track_id: "2".into(),
            position_ms: 77_000,
        });
        writer.flush().await;
        assert!(!pos_path.exists());
        assert_eq!(
            PlayerSession::load_from(&session_path, 7)
                .unwrap()
                .position_ms,
            77_000
        );

        writer.schedule_clear();
        writer.flush().await;
        assert!(!session_path.exists());
        assert!(!pos_path.exists());

        task.abort();
        let _ = std::fs::remove_dir_all(dir);
    }
}
