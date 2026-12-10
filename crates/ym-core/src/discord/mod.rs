use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use discord_rich_presence::{DiscordIpc, DiscordIpcClient, activity};
use tokio::sync::watch;
use tracing::{debug, info, warn};

/// Application ID по умолчанию (можно переопределить в настройках UI).
pub const DEFAULT_DISCORD_CLIENT_ID: &str = "1578804661425537216";
const LEGACY_PLACEHOLDER_ID: &str = "000000000000000000";

/// Данные о текущем треке, передаваемые в модуль Discord Rich Presence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrackInfo {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub cover_url: Option<String>,
    pub duration: Duration,
    pub position: Duration,
    pub is_paused: bool,
    pub show_track_details: bool,
}

/// Состояние подключения Discord RPC для отображения в UI.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscordStatus {
    pub configured: bool,
    pub connected: bool,
    pub last_error: Option<String>,
}

#[derive(Clone)]
struct DesiredPresence {
    client_id: String,
    track: Option<TrackInfo>,
    enabled: bool,
    shutdown: bool,
}

/// Настройки Discord Rich Presence.
#[derive(Debug, Clone)]
pub struct DiscordConfig {
    pub client_id: String,
    pub fallback_large_image: Option<String>,
    pub play_icon_key: Option<String>,
    pub pause_icon_key: Option<String>,
}

/// Хендл для отправки обновлений статуса в изолированный поток Discord IPC.
#[derive(Clone)]
pub struct DiscordRpcHandle {
    desired: watch::Sender<DesiredPresence>,
    status_rx: watch::Receiver<DiscordStatus>,
}

impl DiscordRpcHandle {
    /// Запускает изолированный блокирующий воркер Discord RPC и возвращает канал управления.
    pub fn spawn(mut config: DiscordConfig, enabled: bool) -> Self {
        config.client_id = normalize_client_id(&config.client_id);
        let (desired, rx) = watch::channel(DesiredPresence {
            client_id: config.client_id.clone(),
            track: None,
            enabled,
            shutdown: false,
        });
        let initial_configured = is_valid_client_id(&config.client_id);
        let (status_tx, status_rx) = watch::channel(DiscordStatus {
            configured: initial_configured,
            connected: false,
            last_error: None,
        });

        let runtime = tokio::runtime::Handle::current();
        tokio::task::spawn_blocking(move || {
            let mut worker = DiscordWorker::new(config, status_tx);
            worker.run(runtime, rx);
        });

        Self { desired, status_rx }
    }

    pub fn set_presence(&self, enabled: bool, client_id: String, track: Option<TrackInfo>) {
        self.desired.send_if_modified(|desired| {
            if (desired.enabled, &desired.client_id, &desired.track)
                == (enabled, &client_id, &track)
            {
                return false;
            }
            desired.enabled = enabled;
            desired.client_id = client_id;
            desired.track = track;
            true
        });
    }

    pub async fn shutdown(&self) {
        let mut status = self.subscribe_status();
        self.desired.send_modify(|desired| desired.shutdown = true);
        while status.changed().await.is_ok() {}
    }

    pub fn subscribe_status(&self) -> watch::Receiver<DiscordStatus> {
        self.status_rx.clone()
    }

    pub fn current_status(&self) -> DiscordStatus {
        self.status_rx.borrow().clone()
    }
}

struct DiscordWorker {
    config: DiscordConfig,
    status_tx: watch::Sender<DiscordStatus>,
    client: Option<DiscordIpcClient>,
    connected: bool,
    last_error: Option<String>,
    last_reconnect_attempt: Option<Instant>,
    last_sent: Option<SentPresenceSnapshot>,
}

#[derive(Debug, Clone)]
struct SentPresenceSnapshot {
    track_id: String,
    is_paused: bool,
    expected_start_epoch_sec: i64,
    position_secs: u64,
    show_track_details: bool,
}

impl DiscordWorker {
    fn new(config: DiscordConfig, status_tx: watch::Sender<DiscordStatus>) -> Self {
        Self {
            config,
            status_tx,
            client: None,
            connected: false,
            last_error: None,
            last_reconnect_attempt: None,
            last_sent: None,
        }
    }

    fn run(&mut self, runtime: tokio::runtime::Handle, mut rx: watch::Receiver<DesiredPresence>) {
        let mut was_enabled = false;
        loop {
            let desired = rx.borrow_and_update().clone();
            if desired.shutdown {
                break;
            }
            let changed_id = self.config.client_id != desired.client_id;
            if changed_id || (was_enabled && !desired.enabled) {
                self.clear_sent_presence();
                self.disconnect();
                self.config.client_id = desired.client_id;
                self.last_reconnect_attempt = None;
                self.last_error = None;
                self.publish_status();
            }
            if desired.enabled {
                if !was_enabled || changed_id {
                    self.ensure_connected();
                }
                match desired.track {
                    Some(track) if self.should_push_update(&track) => {
                        self.push_track_presence(&track)
                    }
                    None => self.clear_sent_presence(),
                    _ => {}
                }
            }
            was_enabled = desired.enabled;
            if runtime.block_on(rx.changed()).is_err() {
                break;
            }
        }
        self.clear_sent_presence();
        self.disconnect();
    }

    fn clear_sent_presence(&mut self) {
        if self.last_sent.take().is_some() {
            self.clear_presence();
        }
    }

    fn publish_status(&self) {
        let _ = self.status_tx.send(DiscordStatus {
            configured: is_valid_client_id(&self.config.client_id),
            connected: self.connected,
            last_error: self.last_error.clone(),
        });
    }

    fn disconnect(&mut self) {
        if self.connected
            && let Some(ref mut client) = self.client
        {
            let _ = client.close();
        }
        self.client = None;
        self.connected = false;
        self.publish_status();
    }

    fn should_push_update(&self, track: &TrackInfo) -> bool {
        let Some(prev) = &self.last_sent else {
            return true;
        };
        if prev.track_id != track.track_id
            || prev.is_paused != track.is_paused
            || prev.show_track_details != track.show_track_details
        {
            return true;
        }
        if !track.show_track_details {
            return false;
        }
        if track.is_paused {
            return prev.position_secs != track.position.as_secs();
        }

        let now_sec = current_unix_sec();
        let pos_sec = (track.position.as_secs() as i64).clamp(0, now_sec);
        let current_start = (now_sec - pos_sec).max(0);
        (current_start - prev.expected_start_epoch_sec).abs() >= 2
    }

    fn ensure_connected(&mut self) -> bool {
        if self.connected && self.client.is_some() {
            return true;
        }
        if !is_valid_client_id(&self.config.client_id) {
            self.publish_status();
            return false;
        }
        if let Some(last) = self.last_reconnect_attempt
            && last.elapsed() < Duration::from_secs(5)
        {
            return false;
        }
        self.last_reconnect_attempt = Some(Instant::now());

        let mut client = DiscordIpcClient::new(&self.config.client_id);

        match client.connect() {
            Ok(()) => {
                info!(
                    "Discord RPC подключён (client_id={})",
                    self.config.client_id
                );
                self.client = Some(client);
                self.connected = true;
                self.last_error = None;
                self.publish_status();
                true
            }
            Err(err) => {
                debug!("Discord IPC недоступен: {err}");
                self.client = None;
                self.connected = false;
                self.publish_status();
                false
            }
        }
    }

    fn push_track_presence(&mut self, track: &TrackInfo) {
        if !self.ensure_connected() {
            return;
        }

        let details = fit_discord_text(&track.title);
        let state = track_state_text(track);
        let now_sec = current_unix_sec();
        let pos_sec = (track.position.as_secs() as i64).clamp(0, now_sec);
        let start_sec = (now_sec - pos_sec).max(0);
        let dur_sec = track.duration.as_secs() as i64;

        let mut timestamps = activity::Timestamps::new().start(start_sec);
        if dur_sec > 0 {
            timestamps = timestamps.end(start_sec + dur_sec);
        }

        let large_img = format_discord_cover_url(track.cover_url.as_deref())
            .or_else(|| format_discord_cover_url(self.config.fallback_large_image.as_deref()));

        info!(
            "Discord RPC отправляет set_activity: title='{}', artist='{}', large_image={:?}, start={}, dur={}s",
            details, state, large_img, start_sec, dur_sec
        );

        let track_url = format!("https://music.yandex.ru/track/{}", track.track_id);
        let mut payload = activity::Activity::new()
            .activity_type(activity::ActivityType::Listening)
            .details(&details)
            .state(&state);
        if track.show_track_details {
            if !track.is_paused {
                payload = payload.timestamps(timestamps);
            }
            if !track.track_id.is_empty()
                && track.track_id.bytes().all(|byte| byte.is_ascii_digit())
            {
                payload = payload.buttons(vec![activity::Button::new("Слушать трек", &track_url)]);
            }
        }

        let mut assets = activity::Assets::new()
            .small_image("ym_logo")
            .small_text("Яндекс Музыка");
        if let Some(ref img_url) = large_img {
            assets = assets.large_image(img_url);
        }
        payload = payload.assets(assets);

        let Some(ref mut client) = self.client else {
            return;
        };

        match client.set_activity(payload) {
            Ok(()) => {
                info!(
                    "Discord RPC обновлён: {details} — {state} (large_image={:?})",
                    large_img
                );
                self.last_error = None;
                self.last_sent = Some(SentPresenceSnapshot {
                    track_id: track.track_id.clone(),
                    is_paused: track.is_paused,
                    expected_start_epoch_sec: start_sec,
                    position_secs: track.position.as_secs(),
                    show_track_details: track.show_track_details,
                });
                self.publish_status();
            }
            Err(err) => {
                let msg = format!("ошибка Discord set_activity: {err}");
                warn!("{msg}");
                self.connected = false;
                self.client = None;
                self.last_sent = None;
                self.last_error = Some(msg);
                self.publish_status();
            }
        }
    }

    fn clear_presence(&mut self) {
        if !self.connected {
            return;
        }
        if let Some(ref mut client) = self.client
            && let Err(err) = client.clear_activity()
        {
            warn!("ошибка Discord clear_activity: {err}");
            self.connected = false;
            self.client = None;
            self.publish_status();
        }
    }
}

/// Нормализует URL обложки (`https://avatars.yandex.net/.../300x300`) без дублирования протокола,
/// отсекая пустые строки.
pub fn format_discord_cover_url(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let clean = trimmed
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("//");
    if clean.is_empty() {
        return None;
    }
    let normalized = clean.replace("%%", "300x300");
    Some(format!("https://{normalized}"))
}

pub fn normalize_client_id(id: &str) -> String {
    let t = id.trim();
    if t.is_empty() || t == LEGACY_PLACEHOLDER_ID {
        DEFAULT_DISCORD_CLIENT_ID.to_owned()
    } else {
        t.to_owned()
    }
}

fn is_valid_client_id(id: &str) -> bool {
    let t = id.trim();
    t.len() >= 17 && t != LEGACY_PLACEHOLDER_ID && t.chars().all(|c| c.is_ascii_digit())
}

fn current_unix_sec() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
        .max(0)
}

fn track_state_text(track: &TrackInfo) -> String {
    if !track.is_paused {
        return fit_discord_text(&track.artist);
    }

    if track.show_track_details && !track.duration.is_zero() {
        let format_time = |duration: Duration| {
            let seconds = duration.as_secs();
            format!("{}:{:02}", seconds / 60, seconds % 60)
        };
        return fit_discord_text(&format!(
            "Пауза · {} / {} · {}",
            format_time(track.position.min(track.duration)),
            format_time(track.duration),
            track.artist
        ));
    }
    fit_discord_text(&format!("Пауза · {}", track.artist))
}

/// Приводит строку к ограничениям Discord RPC: длина от 2 символов до 128 байт на границе UTF-8.
fn fit_discord_text(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return "— ".to_owned();
    }
    if trimmed.chars().count() < 2 {
        return format!("{trimmed} ");
    }

    const MAX_BYTES: usize = 128;
    if trimmed.len() <= MAX_BYTES {
        return trimmed.to_owned();
    }

    let mut end = MAX_BYTES.saturating_sub(1);
    while !trimmed.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &trimmed[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fits_cyrillic_and_short_strings() {
        assert_eq!(fit_discord_text("Я"), "Я ");
        assert_eq!(fit_discord_text(""), "— ");
        let long = "Б".repeat(100);
        let fitted = fit_discord_text(&long);
        assert!(fitted.len() <= 130);
        assert!(fitted.ends_with('…'));
    }

    #[test]
    fn paused_presence_freezes_the_time_and_honors_the_details_switch() {
        let mut track = TrackInfo {
            track_id: "1".into(),
            title: "Трек".into(),
            artist: "Исполнитель".into(),
            album: None,
            cover_url: None,
            position: Duration::from_secs(32),
            duration: Duration::from_secs(133),
            is_paused: true,
            show_track_details: true,
        };
        assert_eq!(
            track_state_text(&track),
            "Пауза · 0:32 / 2:13 · Исполнитель"
        );
        track.show_track_details = false;
        assert_eq!(track_state_text(&track), "Пауза · Исполнитель");
        track.is_paused = false;
        assert_eq!(track_state_text(&track), "Исполнитель");
    }

    #[test]
    fn validates_discord_application_id() {
        assert_eq!(DEFAULT_DISCORD_CLIENT_ID, "1578804661425537216");
        assert!(is_valid_client_id(DEFAULT_DISCORD_CLIENT_ID));
        assert!(!is_valid_client_id("000000000000000000"));
        assert!(!is_valid_client_id("abc"));
        assert_eq!(normalize_client_id(""), DEFAULT_DISCORD_CLIENT_ID);
    }

    #[test]
    fn formats_cover_url_to_300x300_without_double_protocol() {
        assert_eq!(
            format_discord_cover_url(Some("avatars.yandex.net/get-music-content/1/2/%%")),
            Some("https://avatars.yandex.net/get-music-content/1/2/300x300".to_owned())
        );
        assert_eq!(
            format_discord_cover_url(Some("https://avatars.yandex.net/get-music-content/1/2/%%")),
            Some("https://avatars.yandex.net/get-music-content/1/2/300x300".to_owned())
        );
        assert_eq!(
            format_discord_cover_url(Some("http://avatars.yandex.net/get-music-content/1/2/%%")),
            Some("https://avatars.yandex.net/get-music-content/1/2/300x300".to_owned())
        );
        assert_eq!(
            format_discord_cover_url(Some("//avatars.yandex.net/get-music-content/1/2/%%")),
            Some("https://avatars.yandex.net/get-music-content/1/2/300x300".to_owned())
        );
        assert_eq!(format_discord_cover_url(Some("   ")), None);
        assert_eq!(format_discord_cover_url(None), None);
    }
}
