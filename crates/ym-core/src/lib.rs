//! Ядро YM Desktop. Автор проекта — awiex.

pub mod api;
pub mod audio_cache;
pub mod auth;
pub mod catalog;
pub mod config;
pub mod discord;
pub mod engine;
pub mod error;
pub mod local_files;
pub mod lyrics_cache;
pub mod offline;
pub mod player;
pub mod playlist_io;
pub mod scrobbler;
pub mod settings;
pub mod updates;

pub use api::{YandexMusicClient, encode_image_data_url, fetch_cover_data_url};
pub use api::models::{
    AccountAbout, Album, AlbumWithTracks, Artist, ArtistBriefInfo, Playlist, SearchArtist,
    SearchResults, StreamInfo, Track,
};
pub use auth::{TokenStore, build_oauth_authorize_url, extract_token_from_redirect};
pub use catalog::{
    FolderGroupSummary, LikedFilterMode, LikedSortMode, deduplicate_tracks,
    filter_and_sort_liked_indices, filter_track_indices, group_local_entries_by_folder,
    normalize_ab_loop, rank_palette_tracks,
};
pub use config::{
    AudioQuality, BUILTIN_EQ_PRESETS, EQ_BAND_FREQUENCIES, EqualizerConfig, find_builtin_eq_preset,
};
pub use discord::{
    DEFAULT_DISCORD_CLIENT_ID, DiscordConfig, DiscordRpcHandle, DiscordStatus, TrackInfo,
};
pub use engine::{
    AppCommand, CatalogRequest, EngineEvent, EngineHandle, MiniPlaybackSnapshot, PlaybackPhase,
    spawn_engine,
};
pub use error::{ApiError, AuthError, DiscordError, PlayerError, YmError};
pub use local_files::{LocalFileEntry, LocalLibraryStore, is_supported_audio_path};
pub use lyrics_cache::{LyricLine, ParsedLyrics, parse_lrc_lyrics};
pub use player::{AudioDeviceList, StreamFormat, list_output_devices};
pub use player::queue::RepeatMode;
pub use playlist_io::PlaylistImportSummary;
pub use scrobbler::{lastfm_exchange_session, lastfm_request_auth_token};
pub use settings::{
    AppSettings, CustomEqPreset, DiscordPreferences, ScrobblerSettings, TrackBookmark,
};
pub use updates::{UpdateCheckInfo, check_github_latest_release};
