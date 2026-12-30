use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::audio_cache::{CACHE_LIMITS_MB, DEFAULT_CACHE_LIMIT_MB};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::config::APP_DATA_NAME;
use crate::config::{AudioQuality, EqualizerConfig};
use crate::discord::DEFAULT_DISCORD_CLIENT_ID;
use crate::{api::models::WaveFilters, player::queue::PlayQueue};

const LEGACY_PLACEHOLDER_DISCORD_ID: &str = "000000000000000000";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayerSession {
    pub uid: u64,
    #[serde(default)]
    pub epoch: u64,
    pub queue: PlayQueue,
    pub position_ms: u64,
    pub wave: Option<SavedWave>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayerPosition {
    pub uid: u64,
    pub epoch: u64,
    pub index: Option<usize>,
    pub track_id: String,
    pub position_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SavedWave {
    #[serde(default)]
    pub station: Option<crate::api::models::WaveStation>,
    #[serde(default)]
    pub radio_session_id: Option<String>,
    pub filters: WaveFilters,
    pub cursor: Option<String>,
    pub batch_id: Option<String>,
    pub track_batches: HashMap<String, String>,
}

fn write_json_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let result = fs::write(&temp, bytes).and_then(|_| fs::rename(&temp, path));
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

fn remove_if_exists(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err),
    }
}

impl PlayerPosition {
    pub(crate) fn path_for_session(session_path: &Path) -> PathBuf {
        session_path.with_file_name("player-position.json")
    }

    fn load_from(path: &Path) -> Option<Self> {
        let raw = fs::read(path).ok()?;
        serde_json::from_slice(&raw)
            .inspect_err(|err| {
                warn!(
                    "не удалось прочитать позицию сессии {}: {err}",
                    path.display()
                )
            })
            .ok()
    }

    pub fn save(&self) -> io::Result<()> {
        let path = PlayerSession::file_path()
            .map(|session_path| Self::path_for_session(&session_path))
            .ok_or_else(|| io::Error::other("папка настроек недоступна"))?;
        self.save_to(&path)
    }

    pub(crate) fn save_to(&self, path: &Path) -> io::Result<()> {
        let bytes = serde_json::to_vec(self)?;
        write_json_atomic(path, &bytes)
    }
}

impl PlayerSession {
    fn file_path() -> Option<PathBuf> {
        AppSettings::file_path().map(|path| path.with_file_name("player-session.json"))
    }

    pub fn load(uid: u64) -> Option<Self> {
        let path = Self::file_path()?;
        Self::load_from(&path, uid)
    }

    pub(crate) fn load_from(path: &Path, uid: u64) -> Option<Self> {
        let raw = fs::read(path).ok()?;
        let mut session: Self = serde_json::from_slice(&raw)
            .inspect_err(|err| warn!("не удалось прочитать сессию {}: {err}", path.display()))
            .ok()?;
        if session.uid != uid {
            return None;
        }
        session.queue.validate_resume();
        let pos_path = PlayerPosition::path_for_session(path);
        if let Some(pos) = PlayerPosition::load_from(&pos_path)
            && pos.uid == uid
            && session.epoch != 0
            && pos.epoch == session.epoch
            && pos.index == session.queue.current_index()
            && session
                .queue
                .current()
                .is_some_and(|track| track.id == pos.track_id)
        {
            session.position_ms = pos.position_ms;
        }
        Some(session)
    }

    pub fn save(&self) -> io::Result<()> {
        let path =
            Self::file_path().ok_or_else(|| io::Error::other("папка настроек недоступна"))?;
        self.save_to(&path)
    }

    pub(crate) fn save_to(&self, path: &Path) -> io::Result<()> {
        let bytes = serde_json::to_vec(self)?;
        write_json_atomic(path, &bytes)?;
        let _ = remove_if_exists(&PlayerPosition::path_for_session(path));
        Ok(())
    }

    pub(crate) fn clear_at(path: &Path) {
        if let Err(err) = remove_if_exists(path) {
            warn!("не удалось удалить сессию плеера: {err}");
        }
        if let Err(err) = remove_if_exists(&PlayerPosition::path_for_session(path)) {
            warn!("не удалось удалить позицию сессии плеера: {err}");
        }
    }

    pub fn clear() {
        if let Some(path) = Self::file_path() {
            Self::clear_at(&path);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DiscordPreferences {
    pub enabled: bool,
    pub show_on_pause: bool,
    pub show_track_details: bool,
}

impl DiscordPreferences {
    pub fn shows_track(self, playing: bool, paused: bool) -> bool {
        self.enabled && (playing || (paused && self.show_on_pause))
    }
}

impl Default for DiscordPreferences {
    fn default() -> Self {
        Self {
            enabled: true,
            show_on_pause: false,
            show_track_details: true,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ScrobblerSettings {
    pub listenbrainz_enabled: bool,
    pub listenbrainz_token: String,
    pub lastfm_enabled: bool,
    pub lastfm_api_key: String,
    pub lastfm_api_secret: String,
    pub lastfm_session_key: String,
    pub lastfm_username: String,
}

impl ScrobblerSettings {
    pub fn lastfm_ready(&self) -> bool {
        self.lastfm_enabled
            && !self.lastfm_api_key.trim().is_empty()
            && !self.lastfm_api_secret.trim().is_empty()
            && !self.lastfm_session_key.trim().is_empty()
    }
}

/// Пользовательские настройки приложения, сохраняемые на диск в JSON.
pub const CROSSFADE_CHOICES_SECS: [u8; 4] = [0, 3, 4, 5];
pub const DEFAULT_CROSSFADE_SECS: u8 = 4;

fn default_crossfade_secs() -> u8 {
    DEFAULT_CROSSFADE_SECS
}

pub fn normalize_crossfade_secs(secs: u8) -> u8 {
    if CROSSFADE_CHOICES_SECS.contains(&secs) {
        secs
    } else {
        DEFAULT_CROSSFADE_SECS
    }
}

pub const DEFAULT_PLAYBACK_SPEED: f32 = 1.0;

fn default_playback_speed() -> f32 {
    DEFAULT_PLAYBACK_SPEED
}

fn default_true() -> bool {
    true
}

fn default_lg_strength() -> u8 {
    65
}

fn default_lg_opacity() -> u8 {
    52
}

pub fn normalize_playback_speed(speed: f32) -> f32 {
    if !speed.is_finite() {
        return DEFAULT_PLAYBACK_SPEED;
    }
    let clamped = speed.clamp(0.5, 2.0);
    (clamped * 20.0).round() / 20.0
}

pub fn normalize_pitch_semitones(semitones: f32) -> f32 {
    if !semitones.is_finite() {
        return 0.0;
    }
    let clamped = semitones.clamp(-12.0, 12.0);
    (clamped * 2.0).round() / 2.0
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct CustomEqPreset {
    pub name: String,
    pub preamp_db: f32,
    pub bands_db: [f32; 10],
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TrackBookmark {
    pub id: String,
    pub track_id: String,
    pub position_ms: u64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    /// Необязательное пользовательское переопределение Discord Application ID (пусто = встроенный ID).
    pub discord_client_id: String,
    pub discord_preferences: DiscordPreferences,
    pub close_to_tray: bool,
    pub close_action_asked: bool,
    pub quality: AudioQuality,
    pub web_free_mode: bool,
    pub offline_directory: Option<PathBuf>,
    pub audio_cache_limit_mb: u32,
    #[serde(default = "default_crossfade_secs")]
    pub crossfade_secs: u8,
    #[serde(default = "default_playback_speed")]
    pub playback_speed: f32,
    pub pitch_semitones: f32,
    pub skip_silence: bool,
    pub volume: f32,
    pub equalizer: EqualizerConfig,
    pub custom_eq_presets: Vec<CustomEqPreset>,
    pub device_eq_presets: std::collections::HashMap<String, String>,
    pub bookmarks: Vec<TrackBookmark>,
    pub search_history: Vec<String>,
    pub audio_output_device: Option<String>,
    pub mini_window_position: Option<(i32, i32)>,
    pub mini_on_tray_minimize: bool,
    pub mini_compact: bool,
    #[serde(default = "default_true")]
    pub mini_always_on_top: bool,
    #[serde(default = "default_true")]
    pub liquid_glass: bool,
    #[serde(default = "default_lg_strength")]
    pub liquid_glass_strength: u8,
    #[serde(default = "default_lg_opacity")]
    pub liquid_glass_opacity: u8,
    pub scrobbler: ScrobblerSettings,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            discord_client_id: String::new(),
            discord_preferences: DiscordPreferences::default(),
            close_to_tray: true,
            close_action_asked: false,
            quality: AudioQuality::Lossless,
            web_free_mode: false,
            offline_directory: None,
            audio_cache_limit_mb: DEFAULT_CACHE_LIMIT_MB,
            crossfade_secs: DEFAULT_CROSSFADE_SECS,
            playback_speed: DEFAULT_PLAYBACK_SPEED,
            pitch_semitones: 0.0,
            skip_silence: false,
            volume: 0.35,
            equalizer: EqualizerConfig::default(),
            custom_eq_presets: Vec::new(),
            device_eq_presets: std::collections::HashMap::new(),
            bookmarks: Vec::new(),
            search_history: Vec::new(),
            audio_output_device: None,
            mini_window_position: None,
            mini_on_tray_minimize: false,
            mini_compact: false,
            mini_always_on_top: true,
            liquid_glass: true,
            liquid_glass_strength: 65,
            liquid_glass_opacity: 52,
            scrobbler: ScrobblerSettings::default(),
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
static MOBILE_DATA_DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

impl AppSettings {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    pub fn init_mobile_data_dir(dir: PathBuf) {
        let _ = MOBILE_DATA_DIR.set(dir);
    }
    pub(crate) fn uses_web_free_mode(&self, has_plus: bool) -> bool {
        self.web_free_mode || !has_plus
    }

    fn file_path() -> Option<PathBuf> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        return MOBILE_DATA_DIR.get().map(|dir| dir.join("settings.json"));

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        dirs::config_dir().map(|dir| dir.join(APP_DATA_NAME).join("settings.json"))
    }

    pub(crate) fn audio_cache_dir() -> Option<PathBuf> {
        Self::file_path().map(|path| path.with_file_name("audio_cache"))
    }

    pub(crate) fn lyrics_cache_dir() -> Option<PathBuf> {
        Self::file_path().map(|path| path.with_file_name("lyrics_cache"))
    }

    pub fn default_offline_dir() -> Option<PathBuf> {
        Self::file_path().map(|path| path.with_file_name("offline_tracks"))
    }

    pub(crate) fn local_files_path() -> Option<PathBuf> {
        Self::file_path().map(|path| path.with_file_name("local_files.json"))
    }

    pub fn local_covers_dir() -> Option<PathBuf> {
        Self::file_path().map(|path| path.with_file_name("local_covers"))
    }

    pub fn offline_dir(&self) -> Option<PathBuf> {
        self.offline_directory
            .clone()
            .or_else(Self::default_offline_dir)
    }

    /// Возвращает эффективный Discord Application ID с учётом пользовательского переопределения,
    /// переменной окружения и встроенного значения по умолчанию.
    pub fn resolve_discord_client_id(override_id: &str) -> String {
        let trimmed = override_id.trim();
        if !Self::is_legacy_or_empty_discord_id(trimmed) {
            return trimmed.to_owned();
        }
        std::env::var("DISCORD_CLIENT_ID")
            .ok()
            .map(|s| s.trim().to_owned())
            .filter(|s| !Self::is_legacy_or_empty_discord_id(s))
            .unwrap_or_else(|| DEFAULT_DISCORD_CLIENT_ID.to_owned())
    }

    fn is_legacy_or_empty_discord_id(id: &str) -> bool {
        id.is_empty()
            || id == LEGACY_PLACEHOLDER_DISCORD_ID
            || id == "1283109459463377011"
            || id == "1566416767265010769"
    }

    pub fn effective_discord_client_id(&self) -> String {
        Self::resolve_discord_client_id(&self.discord_client_id)
    }

    /// Загружает настройки из файла или возвращает значения по умолчанию.
    pub fn load() -> Self {
        let Some(path) = Self::file_path() else {
            return Self::default();
        };
        let Ok(raw) = fs::read_to_string(&path) else {
            return Self::default();
        };
        let mut settings: Self = serde_json::from_str(&raw).unwrap_or_else(|err| {
            warn!("не удалось прочитать настройки {}: {err}", path.display());
            Self::default()
        });
        let trimmed_discord = settings.discord_client_id.trim();
        if Self::is_legacy_or_empty_discord_id(trimmed_discord) {
            settings.discord_client_id.clear();
        }
        if !CACHE_LIMITS_MB.contains(&settings.audio_cache_limit_mb) {
            settings.audio_cache_limit_mb = DEFAULT_CACHE_LIMIT_MB;
        }
        settings.crossfade_secs = normalize_crossfade_secs(settings.crossfade_secs);
        settings.playback_speed = normalize_playback_speed(settings.playback_speed);
        settings.pitch_semitones = normalize_pitch_semitones(settings.pitch_semitones);
        settings.liquid_glass_strength = settings.liquid_glass_strength.min(100);
        settings.liquid_glass_opacity = settings.liquid_glass_opacity.clamp(20, 90);
        settings
    }

    /// Сохраняет настройки в JSON.
    pub fn save(&self) {
        if let Err(error) = self.save_checked() {
            warn!("не удалось сохранить настройки: {error}");
        }
    }

    pub(crate) fn save_checked(&self) -> io::Result<()> {
        let path =
            Self::file_path().ok_or_else(|| io::Error::other("папка настроек недоступна"))?;
        crate::offline::write_atomic(&path, &serde_json::to_vec_pretty(self)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn player_session_replaces_snapshot_and_only_restores_its_account() {
        use crate::{api::models::Track, player::queue::RepeatMode};
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("session-test-{}.json", uuid::Uuid::new_v4()));
        let mut queue = PlayQueue::default();
        let track = |id: &str| Track {
            id: id.into(),
            title: id.into(),
            ..Track::default()
        };
        queue.set_tracks(vec![track("1"), track("2")], Some(1));
        queue.set_repeat(RepeatMode::One);
        queue.toggle_shuffle();
        let mut session = PlayerSession {
            uid: 7,
            epoch: 10,
            queue,
            position_ms: 12_345,
            wave: None,
        };
        session.save_to(&path).unwrap();
        session.position_ms = 24_567;
        session.save_to(&path).unwrap();
        assert!(PlayerSession::load_from(&path, 8).is_none());
        let restored = PlayerSession::load_from(&path, 7).unwrap();
        assert_eq!(restored.position_ms, 24_567);
        assert_eq!(restored.queue.current().unwrap().id, "2");
        assert_eq!(restored.queue.tracks().len(), 2);
        assert_eq!(restored.queue.repeat(), RepeatMode::One);
        assert!(restored.queue.is_shuffled());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn lightweight_position_updates_matching_session_and_ignores_stale_epochs() {
        use crate::api::models::Track;
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target")
            .join(format!("session-pos-test-{}", uuid::Uuid::new_v4()));
        let session_path = dir.join("player-session.json");
        let pos_path = PlayerPosition::path_for_session(&session_path);
        let mut queue = PlayQueue::default();
        let track = |id: &str| Track {
            id: id.into(),
            title: id.into(),
            ..Track::default()
        };
        queue.set_tracks(vec![track("1"), track("2")], Some(1));
        let session = PlayerSession {
            uid: 7,
            epoch: 42,
            queue,
            position_ms: 5_000,
            wave: None,
        };
        session.save_to(&session_path).unwrap();

        // Matching epoch/uid/index/track updates position without touching full session file.
        PlayerPosition {
            uid: 7,
            epoch: 42,
            index: Some(1),
            track_id: "2".into(),
            position_ms: 91_234,
        }
        .save_to(&pos_path)
        .unwrap();
        assert_eq!(
            PlayerSession::load_from(&session_path, 7)
                .unwrap()
                .position_ms,
            91_234
        );

        // Stale epoch or mismatched track is ignored safely.
        PlayerPosition {
            uid: 7,
            epoch: 41,
            index: Some(1),
            track_id: "2".into(),
            position_ms: 111,
        }
        .save_to(&pos_path)
        .unwrap();
        assert_eq!(
            PlayerSession::load_from(&session_path, 7)
                .unwrap()
                .position_ms,
            5_000
        );

        PlayerPosition {
            uid: 7,
            epoch: 42,
            index: Some(1),
            track_id: "1".into(),
            position_ms: 222,
        }
        .save_to(&pos_path)
        .unwrap();
        assert_eq!(
            PlayerSession::load_from(&session_path, 7)
                .unwrap()
                .position_ms,
            5_000
        );

        // Saving full session removes stale position file.
        session.save_to(&session_path).unwrap();
        assert!(!pos_path.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn close_to_tray_defaults_on_and_preserves_explicit_off() {
        let legacy: AppSettings = serde_json::from_str("{}").unwrap();
        assert!(legacy.close_to_tray);
        assert!(!legacy.close_action_asked);
        let disabled: AppSettings = serde_json::from_str(r#"{"closeToTray":false}"#).unwrap();
        let reloaded: AppSettings =
            serde_json::from_str(&serde_json::to_string(&disabled).unwrap()).unwrap();
        assert!(!reloaded.close_to_tray);
    }

    #[test]
    fn audio_cache_defaults_to_one_gib_and_preserves_explicit_off() {
        let legacy: AppSettings = serde_json::from_str("{}").unwrap();
        assert_eq!(legacy.audio_cache_limit_mb, 1024);
        let disabled: AppSettings = serde_json::from_str(r#"{"audioCacheLimitMb":0}"#).unwrap();
        let reloaded: AppSettings =
            serde_json::from_str(&serde_json::to_string(&disabled).unwrap()).unwrap();
        assert_eq!(reloaded.audio_cache_limit_mb, 0);
    }

    #[test]
    fn discord_preferences_migrate_and_preserve_explicit_choices() {
        let legacy: AppSettings =
            serde_json::from_str(r#"{"discordClientId":"123456789012345678"}"#).unwrap();
        assert_eq!(legacy.effective_discord_client_id(), "123456789012345678");
        assert_eq!(legacy.discord_preferences, DiscordPreferences::default());
        let settings = AppSettings {
            discord_client_id: DEFAULT_DISCORD_CLIENT_ID.to_owned(),
            discord_preferences: DiscordPreferences {
                enabled: false,
                show_on_pause: true,
                show_track_details: false,
            },
            ..legacy
        };
        let reloaded: AppSettings =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(
            reloaded.effective_discord_client_id(),
            DEFAULT_DISCORD_CLIENT_ID
        );
        assert_eq!(reloaded.discord_preferences, settings.discord_preferences);
        assert!(!reloaded.discord_preferences.shows_track(true, false));
        assert!(!DiscordPreferences::default().shows_track(false, true));
        assert!(
            DiscordPreferences {
                enabled: true,
                ..reloaded.discord_preferences
            }
            .shows_track(false, true)
        );
    }

    #[test]
    fn crossfade_defaults_to_four_seconds_and_preserves_valid_choices() {
        let legacy: AppSettings = serde_json::from_str("{}").unwrap();
        assert_eq!(legacy.crossfade_secs, 4);
        for valid in [0_u8, 3, 4, 5] {
            let json = format!(r#"{{"crossfadeSecs":{valid}}}"#);
            let parsed: AppSettings = serde_json::from_str(&json).unwrap();
            assert_eq!(normalize_crossfade_secs(parsed.crossfade_secs), valid);
        }
        assert_eq!(normalize_crossfade_secs(12), 4);
    }

    #[test]
    fn audio_output_device_defaults_none_and_round_trips() {
        let legacy: AppSettings = serde_json::from_str("{}").unwrap();
        assert!(legacy.audio_output_device.is_none());
        let custom: AppSettings =
            serde_json::from_str(r#"{"audioOutputDevice":"Speakers (USB Audio)"}"#).unwrap();
        assert_eq!(
            custom.audio_output_device.as_deref(),
            Some("Speakers (USB Audio)")
        );
        let reloaded: AppSettings =
            serde_json::from_str(&serde_json::to_string(&custom).unwrap()).unwrap();
        assert_eq!(
            reloaded.audio_output_device.as_deref(),
            Some("Speakers (USB Audio)")
        );
    }
}
