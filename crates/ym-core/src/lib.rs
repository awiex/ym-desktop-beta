//! Ядро YM Desktop. Автор проекта — awiex.

pub mod api;
pub mod audio_cache;
pub mod auth;
pub mod config;
pub mod discord;
pub mod engine;
pub mod error;
pub mod offline;
pub mod player;
pub mod settings;

pub use api::{YandexMusicClient, encode_image_data_url, fetch_cover_data_url};
pub use api::models::{
    AccountAbout, Album, AlbumWithTracks, Artist, ArtistBriefInfo, Playlist, SearchArtist,
    SearchResults, StreamInfo, Track,
};
pub use auth::{TokenStore, build_oauth_authorize_url, extract_token_from_redirect};
pub use config::{AudioQuality, EQ_BAND_FREQUENCIES, EqualizerConfig};
pub use discord::{
    DEFAULT_DISCORD_CLIENT_ID, DiscordConfig, DiscordRpcHandle, DiscordStatus, TrackInfo,
};
pub use engine::{
    AppCommand, CatalogRequest, EngineEvent, EngineHandle, PlaybackPhase, spawn_engine,
};
pub use error::{ApiError, AuthError, DiscordError, PlayerError, YmError};
pub use player::{AudioDeviceList, StreamFormat, list_output_devices};
pub use player::queue::RepeatMode;
pub use settings::{AppSettings, DiscordPreferences};
