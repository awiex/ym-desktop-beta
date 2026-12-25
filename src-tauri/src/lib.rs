//! Windows-клиент YM Desktop. Автор проекта — awiex.

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
mod android_playback;
#[cfg(windows)]
mod autostart;
mod interface_font;
mod local_file;
mod wallpaper;

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
#[cfg(windows)]
use std::time::Instant;

#[cfg(windows)]
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use serde::{Deserialize, Serialize};
#[cfg(windows)]
use souvlaki::{
    MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig,
    SeekDirection,
};
#[cfg(windows)]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(windows)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(windows)]
use tauri::{WebviewUrl, WebviewWindowBuilder};
#[cfg(windows)]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::broadcast::error::RecvError;
use tracing::warn;
use uuid::Uuid;
#[cfg(windows)]
use ym_core::YandexMusicClient;
use ym_core::api::landing::LandingFeed;
use ym_core::audio_cache::AudioCacheStatus;
use ym_core::engine::{PlaylistEdit, PlaylistEditResult, PlaylistTrackList, QueueEdit};
use ym_core::offline::OfflineLibrary;
use ym_core::{
    Album, AppCommand, AppSettings, AudioDeviceList, AudioQuality, CatalogRequest,
    DiscordPreferences, DiscordStatus, EngineEvent, EngineHandle, EqualizerConfig, PlaybackPhase,
    Playlist, RepeatMode, SearchArtist, SearchResults, StreamFormat, Track,
    build_oauth_authorize_url, extract_token_from_redirect, spawn_engine,
};

#[cfg(windows)]
const BG_POSITION_INTERVAL: Duration = Duration::from_millis(1500);

#[cfg(windows)]
#[derive(Clone)]
struct TrayMenuItems {
    track: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
    prev: MenuItem<tauri::Wry>,
    next: MenuItem<tauri::Wry>,
    like: MenuItem<tauri::Wry>,
}

struct AppState {
    engine: EngineHandle,
    #[cfg(windows)]
    _smtc: Arc<Mutex<Option<MediaControls>>>,
    #[cfg(windows)]
    tray_menu: Mutex<Option<TrayMenuItems>>,
    #[cfg(windows)]
    close_action: Mutex<Option<bool>>,
    exiting: AtomicBool,
    shutdown_finished: AtomicBool,
    #[cfg(windows)]
    window_active: AtomicBool,
}

#[cfg(windows)]
const TRAY_ID: &str = "ym-tray";
#[cfg(windows)]
const TRAY_TITLE: &str = "Яндекс Музыка Beta";

#[cfg(windows)]
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        let result = window
            .show()
            .and_then(|_| window.unminimize())
            .and_then(|_| window.set_focus());
        if let Err(error) = result {
            warn!("не удалось открыть окно из трея: {error}");
        }
        let visible = main_window_visible(&window);
        app.state::<AppState>()
            .window_active
            .store(visible, Ordering::Relaxed);
        let _ = window.emit("ym://wallpaper-visible", visible);
        let _ = window.emit("ym://window-active", visible);
    }
}

#[cfg(windows)]
fn setup_tray(app: &AppHandle) -> tauri::Result<TrayMenuItems> {
    let track = MenuItem::with_id(app, "tray-track", "Нет активного трека", false, None::<&str>)?;
    let open = MenuItem::with_id(
        app,
        "tray-open",
        "Открыть Яндекс Музыку",
        true,
        None::<&str>,
    )?;
    let mini = MenuItem::with_id(app, "tray-mini", "Мини-плеер", true, None::<&str>)?;
    let wave = MenuItem::with_id(app, "tray-wave", "Запустить Мою волну", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "tray-toggle", "Пауза / Продолжить", false, None::<&str>)?;
    let prev = MenuItem::with_id(app, "tray-prev", "Предыдущий трек", false, None::<&str>)?;
    let next = MenuItem::with_id(app, "tray-next", "Следующий трек", false, None::<&str>)?;
    let like = MenuItem::with_id(app, "tray-like", "Нравится ♥", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "tray-quit", "Выйти", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &track,
            &PredefinedMenuItem::separator(app)?,
            &open,
            &mini,
            &wave,
            &PredefinedMenuItem::separator(app)?,
            &toggle,
            &prev,
            &next,
            &like,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(TRAY_TITLE)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show_main_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| {
            let command = match event.id().as_ref() {
                "tray-open" => return show_main_window(app),
                "tray-mini" => {
                    if let Err(error) = toggle_mini_player_inner(app) {
                        warn!("не удалось переключить мини-плеер из трея: {error}");
                    }
                    return;
                }
                "tray-wave" => AppCommand::StartMyWave,
                "tray-quit" => return app.exit(0),
                "tray-toggle" => AppCommand::TogglePause,
                "tray-next" => AppCommand::Next,
                "tray-prev" => AppCommand::Prev,
                "tray-like" => AppCommand::ToggleCurrentTrackLike,
                _ => return,
            };
            let engine = app.state::<AppState>().engine.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = engine.send(command).await {
                    warn!("не удалось отправить команду из трея: {error}");
                }
            });
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(TrayMenuItems {
        track,
        toggle,
        prev,
        next,
        like,
    })
}

#[cfg(windows)]
fn tray_menu_track_label(track: Option<&Track>) -> String {
    let Some(track) = track else {
        return "Нет активного трека".to_owned();
    };
    let artist = track.artists_display();
    let full = if artist.is_empty() {
        track.title.clone()
    } else {
        format!("{artist} — {}", track.title)
    };
    let mut chars = full.chars();
    let truncated: String = chars.by_ref().take(54).collect();
    if chars.next().is_some() {
        format!("{truncated}…")
    } else {
        truncated
    }
}

#[cfg(windows)]
fn sync_tray_menu(
    app: &AppHandle,
    track: Option<&Track>,
    phase: PlaybackPhase,
    liked: bool,
) {
    let state = app.state::<AppState>();
    let Ok(guard) = state.tray_menu.lock() else {
        return;
    };
    let Some(items) = guard.as_ref() else {
        return;
    };
    let active = track.is_some();
    let _ = items.track.set_text(tray_menu_track_label(track));
    let toggle_label = match phase {
        PlaybackPhase::Playing => "Пауза",
        PlaybackPhase::Paused => "Продолжить",
        _ => "Пауза / Продолжить",
    };
    let _ = items.toggle.set_text(toggle_label);
    let _ = items.toggle.set_enabled(active);
    let _ = items.prev.set_enabled(active);
    let _ = items.next.set_enabled(active);
    let _ = items.like.set_enabled(active);
    let _ = items.like.set_text(if active && liked {
        "Нравится ♥ (в любимом)"
    } else {
        "Нравится ♥"
    });
}

#[cfg(windows)]
fn tray_tooltip(track: Option<&Track>) -> String {
    let Some(track) = track else {
        return TRAY_TITLE.to_owned();
    };
    let artist = track.artists_display();
    let title = if artist.is_empty() {
        track.title.clone()
    } else {
        format!("{artist} — {}", track.title)
    };
    // Windows reserves one of the 128 UTF-16 units for the terminator.
    let mut remaining = 127usize;
    title
        .chars()
        .take_while(|character| {
            let Some(next) = remaining.checked_sub(character.len_utf16()) else {
                return false;
            };
            remaining = next;
            true
        })
        .collect()
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum UiPayload {
    Authorized {
        uid: u64,
        login: Option<String>,
        public_name: Option<String>,
        avatar_id: Option<String>,
        masked_phone: Option<String>,
        has_plus: bool,
        offline: bool,
    },
    SignedOut,
    SettingsUpdated {
        settings: AppSettings,
    },
    AudioCacheStatus {
        status: AudioCacheStatus,
    },
    OfflineDownloadProgress {
        uid: u64,
        track_id: String,
        stage: &'static str,
    },
    DiscordStatus {
        configured: bool,
        connected: bool,
        last_error: Option<String>,
    },
    WaveSpectrum {
        spectrum: ym_core::player::dsp::WaveSpectrum,
    },
    WaveState {
        station: Option<ym_core::api::models::WaveStation>,
        active: bool,
        filters: ym_core::api::models::WaveFilters,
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
    },
    PlaybackState {
        track: Option<Track>,
        next_track: Option<Track>,
        position_ms: u64,
        phase: PlaybackPhase,
    },
    StreamFormat {
        format: StreamFormat,
    },
    PlaybackOptions {
        repeat: RepeatMode,
        shuffle: bool,
    },
    PlaybackPosition {
        position_ms: u64,
    },
    Info {
        message: String,
    },
    Error {
        message: String,
    },
}

#[tauri::command]
async fn sign_in(state: State<'_, AppState>, token: String) -> Result<(), String> {
    let clean = if token.contains("access_token=") {
        extract_token_from_redirect(&token).map_err(|e| e.to_string())?
    } else {
        token.trim().to_owned()
    };

    state
        .engine
        .send(AppCommand::SignInWithToken {
            token: clean,
            save_to_keyring: true,
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sign_out(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SignOut)
        .await
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum ProfileDestination {
    Plus,
    Account,
    Support,
    Music,
}

#[tauri::command]
fn open_profile_link(app: AppHandle, destination: ProfileDestination) -> Result<(), String> {
    let url = match destination {
        ProfileDestination::Plus => "https://plus.yandex.ru",
        ProfileDestination::Account => "https://id.yandex.ru",
        ProfileDestination::Support => "https://yandex.ru/support/music/",
        ProfileDestination::Music => "https://music.yandex.ru/",
    };
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| format!("Не удалось открыть ссылку в браузере: {error}"))
}

#[tauri::command]
fn open_releases_page(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(
            "https://github.com/awiex/ym-desktop-beta/releases/latest",
            None::<&str>,
        )
        .map_err(|error| format!("Не удалось открыть страницу релизов: {error}"))
}

#[tauri::command]
async fn toggle_current_track_like(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::ToggleCurrentTrackLike)
        .await
        .map_err(|error| error.to_string())
}

#[cfg(windows)]
fn toggle_mini_player_inner(app: &AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window("mini") {
        let _ = window.close();
        return Ok(false);
    }
    tauri::WebviewWindowBuilder::new(app, "mini", tauri::WebviewUrl::App("mini.html".into()))
        .title("YM Beta — Мини-плеер")
        .inner_size(380.0, 148.0)
        .min_inner_size(340.0, 140.0)
        .resizable(false)
        .maximizable(false)
        .always_on_top(true)
        .transparent(false)
        .build()
        .map_err(|error| format!("Не удалось открыть мини-плеер: {error}"))?;
    Ok(true)
}

#[tauri::command]
fn toggle_mini_player(app: AppHandle) -> Result<bool, String> {
    #[cfg(windows)]
    {
        toggle_mini_player_inner(&app)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Ok(false)
    }
}

#[tauri::command]
fn show_main_from_mini(app: AppHandle) {
    #[cfg(windows)]
    show_main_window(&app);
    #[cfg(not(windows))]
    let _ = app;
}

const OAUTH_CALLBACK: &str = "https://music.yandex.ru/oauth";

fn is_oauth_callback(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("music.yandex.ru")
        && url.port_or_known_default() == Some(443)
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/oauth"
}

fn token_from_oauth_callback(url: &tauri::Url, expected_state: &str) -> Option<String> {
    if !is_oauth_callback(url) {
        return None;
    }
    let states = url
        .query_pairs()
        .chain(url::form_urlencoded::parse(url.fragment()?.as_bytes()));
    let mut states = states.filter(|(key, _)| key == "state");
    if states.next()?.1 != expected_state || states.next().is_some() {
        return None;
    }
    extract_token_from_redirect(url.as_str()).ok()
}

#[cfg(windows)]
#[tauri::command]
async fn open_oauth_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("oauth") {
        let _ = existing.set_focus();
        return Ok(());
    }

    let oauth_state = Uuid::new_v4().to_string();
    let auth_url_str =
        build_oauth_authorize_url(OAUTH_CALLBACK, &oauth_state).map_err(|e| e.to_string())?;
    let auth_url = tauri::Url::parse(&auth_url_str).map_err(|e| e.to_string())?;

    let captured = Arc::new(AtomicBool::new(false));
    let app_handle = app.clone();
    let engine = state.engine.clone();

    WebviewWindowBuilder::new(&app, "oauth", WebviewUrl::External(auth_url))
        .title("Авторизация Яндекс Музыка Beta")
        .incognito(true)
        .inner_size(520.0, 680.0)
        .transparent(false)
        .on_navigation(move |nav_url| {
            if is_oauth_callback(nav_url) {
                let Some(token) = token_from_oauth_callback(nav_url, &oauth_state) else {
                    return false;
                };
                if !captured.swap(true, Ordering::SeqCst) {
                    let eng = engine.clone();
                    let handle = app_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = eng
                            .send(AppCommand::SignInWithToken {
                                token,
                                save_to_keyring: true,
                            })
                            .await;
                        if let Some(win) = handle.get_webview_window("oauth") {
                            let _ = win.close();
                        }
                    });
                }
                return false;
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;

    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn open_oauth_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let oauth_state = Uuid::new_v4().to_string();
    let url = build_oauth_authorize_url(OAUTH_CALLBACK, &oauth_state)
        .map_err(|error| error.to_string())?;
    #[cfg(target_os = "android")]
    let callback = android::show(&app, &url, true).await?;
    #[cfg(target_os = "ios")]
    let callback = tauri_plugin_ym_ios::show_oauth(&app, &url).await?;
    if let Some(callback) = callback {
        let callback = tauri::Url::parse(&callback).map_err(|error| error.to_string())?;
        let token = token_from_oauth_callback(&callback, &oauth_state)
            .ok_or("Яндекс вернул неподтверждённый ответ авторизации.")?;
        state
            .engine
            .send(AppCommand::SignInWithToken {
                token,
                save_to_keyring: true,
            })
            .await
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(not(any(windows, target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn open_oauth_window(_app: AppHandle, _state: State<'_, AppState>) -> Result<(), String> {
    Err("OAuth-окно не поддерживается на этой платформе".to_owned())
}

#[tauri::command]
async fn load_liked(
    state: State<'_, AppState>,
    autoplay: Option<bool>,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Liked {
                autoplay: autoplay.unwrap_or(false),
            },
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_wave(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::StartMyWave)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_pinned_wave(
    state: State<'_, AppState>,
    station: ym_core::api::models::WaveStation,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::StartPinnedWave {
            station,
            request_id,
        })
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn set_wave_reactivity(
    state: State<'_, AppState>,
    visible: bool,
    revision: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetWaveReactivity { visible, revision })
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn set_wave_settings(
    state: State<'_, AppState>,
    filters: ym_core::api::models::WaveFilters,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetWaveSettings {
            filters,
            request_id,
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_playlists(state: State<'_, AppState>, request_id: u64) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Playlists,
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_playlist(
    state: State<'_, AppState>,
    uid: u64,
    kind: u64,
    autoplay: Option<bool>,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Playlist {
                uid,
                kind,
                autoplay: autoplay.unwrap_or(false),
            },
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_to_playlist(
    state: State<'_, AppState>,
    uid: u64,
    kind: u64,
    track_id: String,
    album_id: Option<String>,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::AddTrackToPlaylist {
            uid,
            kind,
            track_id,
            album_id,
        })
        .await
        .map_err(|e| e.to_string())
}

async fn edit_playlist(
    engine: &EngineHandle,
    uid: u64,
    edit: PlaylistEdit,
) -> Result<PlaylistEditResult, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    engine
        .send(AppCommand::EditPlaylist { uid, edit, reply })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn create_playlist(
    state: State<'_, AppState>,
    uid: u64,
    title: String,
    public: bool,
) -> Result<PlaylistEditResult, String> {
    edit_playlist(&state.engine, uid, PlaylistEdit::Create { title, public }).await
}

#[tauri::command]
async fn delete_playlist(
    state: State<'_, AppState>,
    uid: u64,
    kind: u64,
) -> Result<PlaylistEditResult, String> {
    edit_playlist(&state.engine, uid, PlaylistEdit::Delete { kind }).await
}

#[tauri::command]
async fn remove_playlist_track(
    state: State<'_, AppState>,
    uid: u64,
    kind: u64,
    revision: u64,
    index: usize,
    track_id: String,
) -> Result<PlaylistEditResult, String> {
    edit_playlist(
        &state.engine,
        uid,
        PlaylistEdit::RemoveTrack {
            kind,
            revision,
            index,
            track_id,
        },
    )
    .await
}

#[tauri::command]
async fn load_landing(
    state: State<'_, AppState>,
    force: bool,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Landing { force },
        })
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn load_album(
    state: State<'_, AppState>,
    album_id: String,
    autoplay: Option<bool>,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Album {
                id: album_id,
                autoplay: autoplay.unwrap_or(false),
            },
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_collection_media(state: State<'_, AppState>, request_id: u64) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::CollectionMedia,
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_artist(
    state: State<'_, AppState>,
    artist_id: String,
    page: Option<u32>,
    request_id: u64,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Artist {
                id: artist_id,
                page: page.unwrap_or_default(),
            },
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search(
    state: State<'_, AppState>,
    query: String,
    request_id: u64,
    page: Option<u32>,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Catalog {
            request_id,
            request: CatalogRequest::Search {
                query,
                page: page.unwrap_or_default(),
            },
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn like_track(state: State<'_, AppState>, track_id: String) -> Result<(), String> {
    set_track_liked(&state.engine, track_id, true).await
}

#[tauri::command]
async fn unlike_track(state: State<'_, AppState>, track_id: String) -> Result<(), String> {
    set_track_liked(&state.engine, track_id, false).await
}

async fn set_track_liked(
    engine: &EngineHandle,
    track_id: String,
    liked: bool,
) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    engine
        .send(AppCommand::SetTrackLiked {
            track_id,
            liked,
            reply,
        })
        .await
        .map_err(|e| e.to_string())?;
    result.await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_track_similar(
    state: State<'_, AppState>,
    track_id: String,
) -> Result<Vec<Track>, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::GetTrackSimilar { track_id, reply })
        .await
        .map_err(|e| e.to_string())?;
    result.await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_artist_brief(
    state: State<'_, AppState>,
    artist_id: String,
) -> Result<ym_core::ArtistBriefInfo, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::GetArtistBrief { artist_id, reply })
        .await
        .map_err(|e| e.to_string())?;
    result.await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_artist_liked(
    state: State<'_, AppState>,
    artist_id: String,
    liked: bool,
) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::SetArtistLiked {
            artist_id,
            liked,
            reply,
        })
        .await
        .map_err(|e| e.to_string())?;
    result.await.map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn apply_close_action(app: &AppHandle, close_to_tray: bool) -> Result<(), String> {
    if !close_to_tray {
        app.exit(0);
        return Ok(());
    }
    let window = app
        .get_webview_window("main")
        .ok_or("Главное окно недоступно")?;
    app.state::<AppState>()
        .window_active
        .store(false, Ordering::Relaxed);
    window.hide().map_err(|error| error.to_string())?;
    let _ = window.emit("ym://wallpaper-visible", false);
    let _ = window.emit("ym://window-active", false);
    let engine = app.state::<AppState>().engine.clone();
    tauri::async_runtime::spawn(async move {
        let _ = engine.send(AppCommand::SaveSession).await;
    });
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
fn set_close_action(state: State<'_, AppState>, close_to_tray: Option<bool>) -> Result<(), String> {
    let mut action = state
        .close_action
        .lock()
        .map_err(|error| error.to_string())?;
    state
        .engine
        .try_send(AppCommand::SetCloseAction(close_to_tray))
        .map_err(|error| error.to_string())?;
    *action = close_to_tray;
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
fn finish_window_close(
    app: AppHandle,
    state: State<'_, AppState>,
    close_to_tray: bool,
    remember: bool,
) -> Result<(), String> {
    if remember {
        set_close_action(state, Some(close_to_tray))?;
    }
    apply_close_action(&app, close_to_tray)
}

#[tauri::command]
async fn set_audio_cache_limit(state: State<'_, AppState>, limit_mb: u32) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::SetAudioCacheLimit { limit_mb, reply })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn clear_audio_cache(state: State<'_, AppState>) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::ClearAudioCache(reply))
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn get_pins(
    state: State<'_, AppState>,
    uid: u64,
) -> Result<ym_core::api::pins::PinSnapshot, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::GetPins { uid, reply })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn set_pin(
    state: State<'_, AppState>,
    uid: u64,
    id: Option<u64>,
    playlist_owner: Option<u64>,
    seeds: Option<Vec<String>>,
    pinned: bool,
) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::SetPin {
            uid,
            id,
            playlist_owner,
            seeds,
            pinned,
            reply,
        })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OfflineDirectory {
    path: PathBuf,
    is_default: bool,
}

impl OfflineDirectory {
    fn new(path: PathBuf) -> Self {
        let is_default = AppSettings::default_offline_dir().as_ref() == Some(&path);
        Self { path, is_default }
    }
}

#[tauri::command]
async fn get_offline_directory(state: State<'_, AppState>) -> Result<OfflineDirectory, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::GetOfflineDirectory(reply))
        .await
        .map_err(|error| error.to_string())?;
    result
        .await
        .map_err(|error| error.to_string())?
        .map(OfflineDirectory::new)
        .ok_or_else(|| "Папка скачанного недоступна".into())
}

async fn save_offline_directory(
    state: State<'_, AppState>,
    directory: Option<PathBuf>,
) -> Result<OfflineDirectory, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::SetOfflineDirectory { directory, reply })
        .await
        .map_err(|error| error.to_string())?;
    result
        .await
        .map_err(|error| error.to_string())?
        .map(OfflineDirectory::new)
}

#[cfg(windows)]
#[tauri::command]
async fn choose_offline_directory(
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<OfflineDirectory>, String> {
    let current = get_offline_directory(state.clone()).await?;
    let (reply, result) = tokio::sync::oneshot::channel();
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Папка для скачанной музыки");
    if current.path.is_dir() {
        dialog = dialog.set_directory(current.path);
    }
    dialog.pick_folder(move |path| {
        let _ = reply.send(path);
    });
    let selected = result.await.map_err(|error| error.to_string())?;
    let Some(path) = selected else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    let directory = (AppSettings::default_offline_dir().as_ref() != Some(&path)).then_some(path);
    save_offline_directory(state, directory).await.map(Some)
}

#[tauri::command]
async fn reset_offline_directory(state: State<'_, AppState>) -> Result<OfflineDirectory, String> {
    save_offline_directory(state, None).await
}

#[cfg(windows)]
#[tauri::command]
async fn open_offline_directory(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let current = get_offline_directory(state).await?;
    let path = local_file::blocking(move || {
        fs::create_dir_all(&current.path)?;
        Ok(current.path)
    })
    .await?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|error| error.to_string())
}

fn allow_offline_covers(app: &AppHandle, library: OfflineLibrary) -> OfflineLibrary {
    let scope = app.asset_protocol_scope();
    for path in library
        .tracks
        .iter()
        .filter_map(|track| track.cover_path.as_ref())
        .chain(
            library
                .playlists
                .iter()
                .filter_map(|playlist| playlist.cover_path.as_ref()),
        )
    {
        if local_file::is_file(path)
            && !scope.is_allowed(path)
            && let Err(error) = scope.allow_file(path)
        {
            warn!("не удалось открыть доступ к обложке скачанного: {error}");
        }
    }
    library
}

#[cfg(windows)]
fn main_window_visible(window: &tauri::Window) -> bool {
    window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
}

#[tauri::command]
async fn get_offline_tracks(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<OfflineLibrary, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::GetOfflineTracks(reply))
        .await
        .map_err(|error| error.to_string())?;
    result
        .await
        .map_err(|error| error.to_string())?
        .map(|library| allow_offline_covers(&app, library))
}

#[tauri::command]
async fn download_track_offline(
    state: State<'_, AppState>,
    track_id: String,
    expected_uid: u64,
) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::DownloadTrackOffline {
            track_id,
            expected_uid,
            reply,
        })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|_| "Загрузка отменена".to_owned())?
}

#[tauri::command]
async fn prepare_offline_playlist(
    app: AppHandle,
    state: State<'_, AppState>,
    owner: u64,
    kind: u64,
    expected_uid: u64,
) -> Result<OfflineLibrary, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::PrepareOfflinePlaylist {
            owner,
            kind,
            expected_uid,
            reply,
        })
        .await
        .map_err(|error| error.to_string())?;
    result
        .await
        .map_err(|_| "Загрузка отменена".to_owned())?
        .map(|library| allow_offline_covers(&app, library))
}

#[tauri::command]
async fn remove_track_offline(
    state: State<'_, AppState>,
    track_id: Option<String>,
) -> Result<OfflineLibrary, String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::RemoveTrackOffline { track_id, reply })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn fetch_cover_data_url(
    state: State<'_, AppState>,
    url: Option<String>,
    local_path: Option<String>,
) -> Result<String, String> {
    if let Some(raw_path) = local_path.as_deref().filter(|s| !s.trim().is_empty()) {
        if let Ok(offline) = get_offline_directory(state).await {
            let covers_root = offline.path.join("covers");
            let candidate = PathBuf::from(raw_path);
            if let (Ok(root_canon), Ok(file_canon)) =
                (fs::canonicalize(&covers_root), fs::canonicalize(&candidate))
                && file_canon.starts_with(&root_canon)
            {
                let encoded = tokio::task::spawn_blocking(move || {
                    fs::read(&file_canon)
                        .ok()
                        .and_then(|bytes| ym_core::encode_image_data_url(&bytes, None))
                })
                .await
                .ok()
                .flatten();
                if let Some(data_url) = encoded {
                    return Ok(data_url);
                }
            }
        }
    }

    let remote = url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "URL обложки не указан".to_owned())?;
    ym_core::fetch_cover_data_url(remote)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn fetch_lyrics(state: State<'_, AppState>, track_id: String) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::FetchLyrics(track_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn play_tracks(
    state: State<'_, AppState>,
    tracks: Vec<Track>,
    start_index: usize,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::PlayTracks {
            tracks,
            start_index,
        })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn enqueue_next(state: State<'_, AppState>, track: Track) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::EnqueueNext(track))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_ui(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SyncUi)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn play_at(state: State<'_, AppState>, index: usize) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::PlayAt(index))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn edit_queue(
    state: State<'_, AppState>,
    revision: u64,
    edit: QueueEdit,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::EditQueue { revision, edit })
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn toggle_pause(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::TogglePause)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn next_track(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Next)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn dislike_track(state: State<'_, AppState>, track_id: String) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::DislikeTrack { track_id })
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn prev_track(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Prev)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn seek_ms(state: State<'_, AppState>, position_ms: u64) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::Seek(Duration::from_millis(position_ms)))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_volume(state: State<'_, AppState>, volume: f32) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetVolume(volume))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn toggle_shuffle(state: State<'_, AppState>) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::ToggleShuffle)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn set_repeat(state: State<'_, AppState>, mode: String) -> Result<(), String> {
    let repeat = match mode.as_str() {
        "all" => RepeatMode::All,
        "one" => RepeatMode::One,
        _ => RepeatMode::None,
    };
    state
        .engine
        .send(AppCommand::SetRepeat(repeat))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_equalizer(
    state: State<'_, AppState>,
    equalizer: EqualizerConfig,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetEqualizer(equalizer))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_crossfade_secs(
    state: State<'_, AppState>,
    secs: u8,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetCrossfadeSecs(secs))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_audio_devices(state: State<'_, AppState>) -> Result<AudioDeviceList, String> {
    let (reply, rx) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::ListAudioDevices(reply))
        .await
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_audio_device(
    state: State<'_, AppState>,
    device_name: Option<String>,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetAudioDevice(device_name))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_discord_client_id(
    state: State<'_, AppState>,
    client_id: String,
) -> Result<(), String> {
    let client_id = client_id.trim().to_owned();
    if !(client_id.is_empty()
        || ((17..=20).contains(&client_id.len())
            && client_id.bytes().all(|byte| byte.is_ascii_digit())
            && client_id.parse::<u64>().is_ok_and(|id| id > 0)))
    {
        return Err("Client ID должен содержать от 17 до 20 цифр".to_owned());
    }
    state
        .engine
        .send(AppCommand::SetDiscordClientId(client_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_discord_preferences(
    state: State<'_, AppState>,
    preferences: DiscordPreferences,
) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetDiscordPreferences(preferences))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_ui_scale(window: tauri::WebviewWindow, percent: u8) -> Result<(), String> {
    if ![90, 100, 110].contains(&percent) {
        return Err("Недопустимый масштаб интерфейса".to_owned());
    }
    window
        .set_zoom(f64::from(percent) / 100.0)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_web_free_mode(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    let (reply, result) = tokio::sync::oneshot::channel();
    state
        .engine
        .send(AppCommand::SetWebFreeMode { enabled, reply })
        .await
        .map_err(|error| error.to_string())?;
    result.await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn set_quality(state: State<'_, AppState>, quality: AudioQuality) -> Result<(), String> {
    state
        .engine
        .send(AppCommand::SetQuality(quality))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
#[tauri::command]
fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    autostart::is_enabled(&app, TRAY_TITLE)
}

#[cfg(windows)]
#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    autostart::set_enabled(&app, TRAY_TITLE, enabled)
}

/// Подключает стандартные Windows SMTC (медиа-клавиши) через `souvlaki` без глобальных keyboard hooks.
#[cfg(windows)]
fn init_smtc(app: &AppHandle, engine: EngineHandle) -> Option<MediaControls> {
    let window = app.get_webview_window("main")?;

    #[cfg(target_os = "windows")]
    let hwnd = match window.window_handle() {
        Ok(handle) => match handle.as_raw() {
            RawWindowHandle::Win32(win32) => Some(win32.hwnd.get() as *mut std::ffi::c_void),
            _ => None,
        },
        Err(err) => {
            warn!("не удалось получить HWND для SMTC: {err}");
            None
        }
    };

    #[cfg(not(target_os = "windows"))]
    let hwnd = None;

    let config = PlatformConfig {
        dbus_name: "ym_desktop",
        display_name: "Яндекс Музыка",
        hwnd,
    };

    let mut controls = match MediaControls::new(config) {
        Ok(c) => c,
        Err(err) => {
            warn!("SMTC недоступен: {err}");
            return None;
        }
    };

    if let Err(err) = controls.attach(move |event: MediaControlEvent| {
        let cmd = match event {
            MediaControlEvent::Play => Some(AppCommand::Play),
            MediaControlEvent::Pause | MediaControlEvent::Stop => Some(AppCommand::Pause),
            MediaControlEvent::Toggle => Some(AppCommand::TogglePause),
            MediaControlEvent::Next => Some(AppCommand::Next),
            MediaControlEvent::Previous => Some(AppCommand::Prev),
            MediaControlEvent::Seek(SeekDirection::Forward) => Some(AppCommand::SeekBy(10)),
            MediaControlEvent::Seek(SeekDirection::Backward) => Some(AppCommand::SeekBy(-10)),
            MediaControlEvent::SeekBy(SeekDirection::Forward, dur) => {
                Some(AppCommand::SeekBy(dur.as_secs() as i64))
            }
            MediaControlEvent::SeekBy(SeekDirection::Backward, dur) => {
                Some(AppCommand::SeekBy(-(dur.as_secs() as i64)))
            }
            MediaControlEvent::SetPosition(pos) => Some(AppCommand::Seek(pos.0)),
            _ => None,
        };
        if let Some(c) = cmd {
            let _ = engine.try_send(c);
        }
    }) {
        warn!("не удалось подключить обработчик SMTC: {err}");
        return None;
    }

    Some(controls)
}

#[cfg(windows)]
const SMTC_PLAYING_DRIFT_THRESHOLD: Duration = Duration::from_millis(600);
#[cfg(windows)]
const SMTC_PAUSED_DRIFT_THRESHOLD: Duration = Duration::from_millis(50);

#[cfg(windows)]
#[derive(Default)]
struct SmtcSync {
    last_track_id: Option<String>,
    last_paused: Option<bool>,
    synced_position: Duration,
    synced_at: Option<Instant>,
}

#[cfg(windows)]
struct SmtcUpdate {
    update_metadata: bool,
    playback: Option<MediaPlayback>,
}

#[cfg(windows)]
impl SmtcSync {
    fn has_position_drift(&self, position: Duration, is_paused: bool, now: Instant) -> bool {
        let Some(synced_at) = self.synced_at else {
            return true;
        };
        if is_paused {
            return position.abs_diff(self.synced_position) >= SMTC_PAUSED_DRIFT_THRESHOLD;
        }
        let expected = self
            .synced_position
            .saturating_add(now.saturating_duration_since(synced_at));
        position.abs_diff(expected) >= SMTC_PLAYING_DRIFT_THRESHOLD
    }

    fn sync_state(
        &mut self,
        track: Option<&Track>,
        position: Duration,
        is_paused: bool,
        now: Instant,
    ) -> SmtcUpdate {
        let next_track_id = track.map(|t| t.id.as_str());
        let track_changed = self.last_track_id.as_deref() != next_track_id;
        let pause_changed = self.last_paused != Some(is_paused);

        if track.is_none() {
            self.last_track_id = None;
            self.last_paused = None;
            self.synced_position = Duration::ZERO;
            self.synced_at = None;
            return SmtcUpdate {
                update_metadata: false,
                playback: track_changed.then_some(MediaPlayback::Stopped),
            };
        }

        if track_changed {
            self.last_track_id = track.map(|t| t.id.clone());
        }

        let position_jumped = self.has_position_drift(position, is_paused, now);
        let playback = if track_changed || pause_changed || position_jumped {
            self.last_paused = Some(is_paused);
            self.synced_position = position;
            self.synced_at = Some(now);
            Some(media_playback(position, is_paused))
        } else {
            None
        };

        SmtcUpdate {
            update_metadata: track_changed,
            playback,
        }
    }

    fn sync_position(&mut self, position: Duration, now: Instant) -> Option<MediaPlayback> {
        let is_paused = self.last_paused?;
        if self.last_track_id.is_none() || !self.has_position_drift(position, is_paused, now) {
            return None;
        }
        self.synced_position = position;
        self.synced_at = Some(now);
        Some(media_playback(position, is_paused))
    }
}

#[cfg(windows)]
fn media_playback(position: Duration, is_paused: bool) -> MediaPlayback {
    let progress = Some(MediaPosition(position));
    if is_paused {
        MediaPlayback::Paused { progress }
    } else {
        MediaPlayback::Playing { progress }
    }
}

#[cfg(windows)]
fn update_smtc(
    smtc: &Arc<Mutex<Option<MediaControls>>>,
    sync: &mut SmtcSync,
    track: Option<&Track>,
    position: Duration,
    is_paused: bool,
) {
    let Ok(mut guard) = smtc.lock() else {
        return;
    };
    let Some(controls) = guard.as_mut() else {
        return;
    };

    let update = sync.sync_state(track, position, is_paused, Instant::now());
    if update.update_metadata
        && let Some(t) = track
    {
        let artist = t.artists_display();
        let album = t.primary_album();
        let cover = t
            .raw_cover_uri()
            .map(|uri| YandexMusicClient::format_cover_url(uri, Some(400)))
            .filter(|url| url.starts_with("https://") || url.starts_with("http://"));
        let duration = t.duration_ms.map(Duration::from_millis);
        if let Err(err) = controls.set_metadata(MediaMetadata {
            title: Some(&t.title),
            artist: Some(&artist),
            album,
            cover_url: cover.as_deref(),
            duration,
        }) {
            warn!("ошибка обновления SMTC с обложкой: {err}");
            if cover.is_some()
                && let Err(fallback_err) = controls.set_metadata(MediaMetadata {
                    title: Some(&t.title),
                    artist: Some(&artist),
                    album,
                    cover_url: None,
                    duration,
                })
            {
                warn!("ошибка обновления SMTC без обложки: {fallback_err}");
            }
        }
    }
    if let Some(playback) = update.playback
        && let Err(err) = controls.set_playback(playback)
    {
        warn!("ошибка обновления статуса SMTC: {err}");
    }
}

#[cfg(windows)]
fn update_smtc_position(
    smtc: &Arc<Mutex<Option<MediaControls>>>,
    sync: &mut SmtcSync,
    position: Duration,
) {
    let Some(playback) = sync.sync_position(position, Instant::now()) else {
        return;
    };
    let Ok(mut guard) = smtc.lock() else {
        return;
    };
    if let Some(controls) = guard.as_mut() {
        let _ = controls.set_playback(playback);
    }
}

#[tauri::command]
async fn android_live_updates_settings(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return android_playback::live_updates_settings(&app).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(())
    }
}

fn spawn_ui_bridge(
    app: AppHandle,
    #[cfg(windows)] smtc: Arc<Mutex<Option<MediaControls>>>,
    mut rx: tokio::sync::broadcast::Receiver<EngineEvent>,
    engine: EngineHandle,
) {
    tauri::async_runtime::spawn(async move {
        #[cfg(target_os = "android")]
        let mut android_media = android_playback::MediaSync::new(engine.clone());
        #[cfg(target_os = "ios")]
        let mut ios_media = tauri_plugin_ym_ios::IosMediaSync::new(engine.clone());
        #[cfg(windows)]
        let mut smtc_sync = SmtcSync::default();
        #[cfg(windows)]
        let mut last_tooltip = TRAY_TITLE.to_owned();
        #[cfg(windows)]
        let mut last_bg_position_emit: Option<Instant> = None;
        #[cfg(windows)]
        let mut tray_track_id: Option<String> = None;

        loop {
            let evt = match rx.recv().await {
                Ok(evt) => evt,
                Err(RecvError::Lagged(skipped)) => {
                    warn!("мост UI пропустил событий: {skipped}");
                    if engine.send(AppCommand::SyncUi).await.is_err() {
                        break;
                    }
                    continue;
                }
                Err(RecvError::Closed) => break,
            };
            let payload = match evt {
                EngineEvent::Authorized {
                    account: acc,
                    offline,
                } => UiPayload::Authorized {
                    uid: acc.uid,
                    login: acc.login,
                    public_name: acc.public_name,
                    avatar_id: acc.avatar_id,
                    masked_phone: acc.masked_phone,
                    has_plus: acc.has_plus,
                    offline,
                },
                EngineEvent::SignedOut => {
                    #[cfg(windows)]
                    {
                        tray_track_id = None;
                        sync_tray_menu(&app, None, PlaybackPhase::Idle, false);
                        if last_tooltip != TRAY_TITLE {
                            if let Some(tray) = app.tray_by_id(TRAY_ID) {
                                let _ = tray.set_tooltip(Some(TRAY_TITLE));
                            }
                            last_tooltip = TRAY_TITLE.to_owned();
                        }
                        update_smtc(&smtc, &mut smtc_sync, None, Duration::ZERO, true);
                    }
                    #[cfg(target_os = "ios")]
                    ios_media
                        .state(&app, None, Duration::ZERO, PlaybackPhase::Idle, false)
                        .await;
                    UiPayload::SignedOut
                }
                EngineEvent::SettingsUpdated(settings) => UiPayload::SettingsUpdated { settings },
                EngineEvent::AudioCacheStatus(status) => UiPayload::AudioCacheStatus { status },
                EngineEvent::OfflineDownloadProgress {
                    uid,
                    track_id,
                    stage,
                } => UiPayload::OfflineDownloadProgress {
                    uid,
                    track_id,
                    stage,
                },
                EngineEvent::DiscordStatus(DiscordStatus {
                    configured,
                    connected,
                    last_error,
                }) => UiPayload::DiscordStatus {
                    configured,
                    connected,
                    last_error,
                },
                EngineEvent::WaveSpectrum(spectrum) => {
                    #[cfg(windows)]
                    if !app.state::<AppState>().window_active.load(Ordering::Relaxed) {
                        continue;
                    }
                    UiPayload::WaveSpectrum { spectrum }
                }
                EngineEvent::WaveState {
                    station,
                    active,
                    filters,
                    request_id,
                } => UiPayload::WaveState {
                    station,
                    active,
                    filters,
                    request_id,
                },
                EngineEvent::QueueUpdated {
                    tracks,
                    current_index,
                    next_track,
                    revision,
                } => UiPayload::QueueUpdated {
                    tracks,
                    current_index,
                    next_track,
                    revision,
                },
                EngineEvent::ViewTracksLoaded {
                    request_id,
                    source,
                    tracks,
                    page,
                    has_more,
                    playlist,
                } => UiPayload::ViewTracksLoaded {
                    request_id,
                    source,
                    tracks,
                    page,
                    has_more,
                    playlist,
                },
                EngineEvent::PlaylistsLoaded {
                    request_id,
                    playlists,
                    liked_playlists,
                } => UiPayload::PlaylistsLoaded {
                    request_id,
                    playlists,
                    liked_playlists,
                },
                EngineEvent::PlaylistsPreview {
                    request_id,
                    playlists,
                } => UiPayload::PlaylistsPreview {
                    request_id,
                    playlists,
                },
                EngineEvent::CollectionMediaLoaded {
                    request_id,
                    artists,
                    albums,
                    upcoming_albums,
                } => UiPayload::CollectionMediaLoaded {
                    request_id,
                    artists,
                    albums,
                    upcoming_albums,
                },
                EngineEvent::SearchResults {
                    request_id,
                    page,
                    results,
                } => UiPayload::SearchResults {
                    request_id,
                    page,
                    results,
                },
                EngineEvent::LandingLoaded { request_id, feed } => {
                    UiPayload::LandingLoaded { request_id, feed }
                }
                EngineEvent::LandingPreview { request_id, feed } => {
                    UiPayload::LandingPreview { request_id, feed }
                }
                EngineEvent::RequestFailed {
                    request_id,
                    message,
                } => UiPayload::RequestFailed {
                    request_id,
                    message,
                },
                EngineEvent::TrackLikeUpdated { track_id, liked } => {
                    #[cfg(windows)]
                    if tray_track_id.as_deref() == Some(track_id.as_str()) {
                        let state = app.state::<AppState>();
                        if let Ok(guard) = state.tray_menu.lock()
                            && let Some(items) = guard.as_ref()
                        {
                            let _ = items.like.set_text(if liked {
                                "Нравится ♥ (в любимом)"
                            } else {
                                "Нравится ♥"
                            });
                        }
                    }
                    UiPayload::TrackLikeUpdated { track_id, liked }
                }
                EngineEvent::PlaylistTracksChanged { uid, kind } => {
                    UiPayload::PlaylistTracksChanged { uid, kind }
                }
                EngineEvent::LyricsLoaded { track_id, lyrics } => {
                    UiPayload::LyricsLoaded { track_id, lyrics }
                }
                EngineEvent::PlaybackState {
                    track,
                    track_liked,
                    next_track,
                    position,
                    phase,
                    play_when_ready,
                } => {
                    #[cfg(windows)]
                    {
                        tray_track_id = track.as_ref().map(|t| t.id.clone());
                        sync_tray_menu(&app, track.as_ref(), phase, track_liked);
                        let tooltip = tray_tooltip(
                            track.as_ref().filter(|_| phase == PlaybackPhase::Playing),
                        );
                        if tooltip != last_tooltip {
                            if let Some(tray) = app.tray_by_id(TRAY_ID) {
                                let _ = tray.set_tooltip(Some(&tooltip));
                            }
                            last_tooltip = tooltip;
                        }
                        update_smtc(
                            &smtc,
                            &mut smtc_sync,
                            track.as_ref().filter(|_| {
                                matches!(
                                    phase,
                                    PlaybackPhase::Loading
                                        | PlaybackPhase::Playing
                                        | PlaybackPhase::Paused
                                )
                            }),
                            position,
                            phase == PlaybackPhase::Paused || !play_when_ready,
                        );
                    }
                    #[cfg(target_os = "android")]
                    android_media
                        .state(&app, track.as_ref(), position, phase, play_when_ready)
                        .await;
                    #[cfg(target_os = "ios")]
                    ios_media
                        .state(&app, track.as_ref(), position, phase, play_when_ready)
                        .await;
                    #[cfg(not(any(target_os = "android", target_os = "ios")))]
                    let _ = play_when_ready;
                    #[cfg(not(windows))]
                    let _ = track_liked;
                    UiPayload::PlaybackState {
                        track,
                        next_track,
                        position_ms: position.as_millis() as u64,
                        phase,
                    }
                }
                EngineEvent::StreamFormat(format) => UiPayload::StreamFormat { format },
                EngineEvent::PlaybackOptions { repeat, shuffle } => {
                    UiPayload::PlaybackOptions { repeat, shuffle }
                }
                EngineEvent::PlaybackPosition(position) => {
                    #[cfg(windows)]
                    {
                        update_smtc_position(&smtc, &mut smtc_sync, position);
                        if !app.state::<AppState>().window_active.load(Ordering::Relaxed) {
                            let now = Instant::now();
                            if last_bg_position_emit.is_some_and(|prev| {
                                now.saturating_duration_since(prev) < BG_POSITION_INTERVAL
                            }) {
                                continue;
                            }
                            last_bg_position_emit = Some(now);
                        } else {
                            last_bg_position_emit = None;
                        }
                    }
                    #[cfg(target_os = "android")]
                    android_media.position(&app, position).await;
                    #[cfg(target_os = "ios")]
                    ios_media.position(&app, position).await;
                    UiPayload::PlaybackPosition {
                        position_ms: position.as_millis() as u64,
                    }
                }
                EngineEvent::Info(message) => UiPayload::Info { message },
                EngineEvent::Error(message) => UiPayload::Error { message },
            };
            let _ = app.emit("ym://state", payload);
        }
    });
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LogsSnapshot {
    path: String,
    content: String,
}

#[tauri::command]
fn read_app_logs() -> Result<LogsSnapshot, String> {
    let path = resolve_log_path();
    let content = fs::read_to_string(&path).unwrap_or_else(|_| "Журнал пока пуст.".to_owned());
    let lines: Vec<&str> = content.lines().collect();
    let tail = if lines.len() > 300 {
        lines[lines.len() - 300..].join("\n")
    } else {
        content
    };
    Ok(LogsSnapshot {
        path: path.display().to_string(),
        content: tail,
    })
}

#[tauri::command]
fn clear_app_logs() -> Result<(), String> {
    let path = resolve_log_path();
    fs::write(&path, "").map_err(|e| e.to_string())
}

#[cfg(windows)]
fn resolve_log_path() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("app.log")))
        .unwrap_or_else(|| PathBuf::from("app.log"))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
static MOBILE_LOG_FILE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

#[cfg(not(windows))]
fn resolve_log_path() -> PathBuf {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    if let Some(path) = MOBILE_LOG_FILE.get() {
        return path.clone();
    }
    PathBuf::from("app.log")
}

struct SharedLogFile(Arc<Mutex<Option<File>>>);

impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for SharedLogFile {
    type Writer = LogGuardWriter;

    fn make_writer(&'a self) -> Self::Writer {
        LogGuardWriter(self.0.clone())
    }
}

struct LogGuardWriter(Arc<Mutex<Option<File>>>);

impl Write for LogGuardWriter {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if let Ok(mut guard) = self.0.lock()
            && let Some(ref mut file) = *guard
        {
            let _ = file.write_all(buf);
            let _ = file.flush();
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        if let Ok(mut guard) = self.0.lock()
            && let Some(ref mut file) = *guard
        {
            let _ = file.flush();
        }
        Ok(())
    }
}

fn init_file_logging() {
    let path = resolve_log_path();
    if let Ok(meta) = fs::metadata(&path)
        && meta.len() > 2 * 1024 * 1024
    {
        let backup = path.with_extension("log.1");
        let _ = fs::remove_file(&backup);
        if fs::rename(&path, &backup).is_err() {
            let _ = fs::write(&path, "");
        }
    }
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .ok();
    let shared = SharedLogFile(Arc::new(Mutex::new(file)));
    let _ = tracing_subscriber::fmt()
        .with_writer(shared)
        .with_ansi(false)
        .with_max_level(tracing::Level::INFO)
        .try_init();
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::mobile_entry_point]
fn mobile_main() {
    run_app().expect("Не удалось запустить YM Beta");
}

#[cfg(windows)]
fn apply_background_process_priority() -> Result<(), std::io::Error> {
    use windows_sys::Win32::System::Threading::{
        BELOW_NORMAL_PRIORITY_CLASS, GetCurrentProcess, SetPriorityClass,
    };
    // SAFETY: `GetCurrentProcess` returns a pseudo-handle valid for the current process.
    if unsafe { SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

#[tokio::main]
pub async fn run_app() -> anyhow::Result<()> {
    #[cfg(windows)]
    let priority_result = apply_background_process_priority();
    tauri::async_runtime::set(tokio::runtime::Handle::current());

    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        show_main_window(app)
    }));
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android::init()).plugin(android_playback::init());
    #[cfg(target_os = "ios")]
    let builder = builder.plugin(tauri_plugin_ym_ios::init());

    let builder = builder
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .setup(move |app| {
            let data_dir = app.path().app_data_dir()?;
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                fs::create_dir_all(&data_dir)?;
                AppSettings::init_mobile_data_dir(data_dir.clone());
                let _ = MOBILE_LOG_FILE.set(data_dir.join("app.log"));
                #[cfg(target_os = "android")]
                ym_core::auth::init_android_credentials()?;
                #[cfg(target_os = "ios")]
                ym_core::auth::init_ios_credentials()?;
            }
            init_file_logging();
            #[cfg(windows)]
            if let Err(error) = priority_result {
                warn!("не удалось понизить приоритет процесса: {error}");
            }
            let settings = AppSettings::load();
            #[cfg(windows)]
            let close_action = settings
                .close_action_asked
                .then_some(settings.close_to_tray);
            let engine = spawn_engine(settings)?;
            #[cfg(windows)]
            let smtc = Arc::new(Mutex::new(None));
            let rx = engine.subscribe();
            app.manage(AppState {
                engine: engine.clone(),
                #[cfg(windows)]
                _smtc: smtc.clone(),
                #[cfg(windows)]
                tray_menu: Mutex::new(None),
                #[cfg(windows)]
                close_action: Mutex::new(close_action),
                exiting: AtomicBool::new(false),
                shutdown_finished: AtomicBool::new(false),
                #[cfg(windows)]
                window_active: AtomicBool::new(!autostart::launched_minimized()),
            });
            app.manage(wallpaper::WallpaperStore::open(data_dir.clone()));
            app.manage(Arc::new(interface_font::FontStore::open(data_dir)));
            #[cfg(windows)]
            {
                let tray_items = setup_tray(app.handle())?;
                if let Ok(mut guard) = app.state::<AppState>().tray_menu.lock() {
                    *guard = Some(tray_items);
                }
                let controls = init_smtc(app.handle(), engine.clone());
                if let Ok(mut guard) = smtc.lock() {
                    *guard = controls;
                }
                spawn_ui_bridge(app.handle().clone(), smtc.clone(), rx, engine.clone());
                if autostart::launched_minimized()
                    && let Some(window) = app.get_webview_window("main")
                {
                    app.state::<AppState>()
                        .window_active
                        .store(false, Ordering::Relaxed);
                    let _ = window.hide();
                    let _ = window.emit("ym://wallpaper-visible", false);
                    let _ = window.emit("ym://window-active", false);
                }
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            spawn_ui_bridge(app.handle().clone(), rx, engine);
            Ok(())
        });

    #[cfg(windows)]
    let builder = builder.on_window_event(|window, event| {
        if window.label() == "main"
            && matches!(
                event,
                tauri::WindowEvent::Focused(_) | tauri::WindowEvent::Resized(_)
            )
        {
            let visible = main_window_visible(window);
            window
                .state::<AppState>()
                .window_active
                .store(visible, Ordering::Relaxed);
            let _ = window.emit("ym://wallpaper-visible", visible);
            let _ = window.emit("ym://window-active", visible);
        }
        if window.label() == "main"
            && let tauri::WindowEvent::CloseRequested { api, .. } = event
        {
            api.prevent_close();
            let state = window.state::<AppState>();
            if state.exiting.load(Ordering::Relaxed) {
                return;
            }
            let action = state.close_action.lock().ok().and_then(|action| *action);
            if let Some(close_to_tray) = action {
                if let Err(error) = apply_close_action(window.app_handle(), close_to_tray) {
                    warn!("не удалось обработать закрытие окна: {error}");
                }
            } else {
                let _ = window.emit("ym://confirm-window-close", ());
            }
        }
    });
    builder
        .invoke_handler(tauri::generate_handler![
            sign_in,
            sign_out,
            open_profile_link,
            open_oauth_window,
            load_liked,
            start_wave,
            set_wave_settings,
            start_pinned_wave,
            android_live_updates_settings,
            set_wave_reactivity,
            fetch_playlists,
            load_playlist,
            add_to_playlist,
            create_playlist,
            delete_playlist,
            remove_playlist_track,
            load_album,
            load_collection_media,
            load_landing,
            load_artist,
            search,
            like_track,
            unlike_track,
            get_track_similar,
            get_artist_brief,
            set_artist_liked,
            fetch_cover_data_url,
            fetch_lyrics,
            play_tracks,
            enqueue_next,
            sync_ui,
            play_at,
            edit_queue,
            toggle_pause,
            next_track,
            dislike_track,
            prev_track,
            seek_ms,
            set_volume,
            set_repeat,
            toggle_shuffle,
            set_equalizer,
            set_crossfade_secs,
            list_audio_devices,
            set_audio_device,
            set_discord_client_id,
            set_discord_preferences,
            set_ui_scale,
            set_quality,
            set_web_free_mode,
            #[cfg(windows)]
            set_close_action,
            #[cfg(windows)]
            finish_window_close,
            #[cfg(windows)]
            get_autostart_enabled,
            #[cfg(windows)]
            set_autostart_enabled,
            wallpaper::get_wallpaper,
            wallpaper::choose_wallpaper,
            wallpaper::reset_wallpaper,
            wallpaper::set_wallpaper_options,
            interface_font::get_interface_font,
            interface_font::choose_interface_font,
            interface_font::commit_interface_font,
            interface_font::discard_interface_font,
            interface_font::set_system_interface_font,
            interface_font::reset_interface_font,
            set_audio_cache_limit,
            clear_audio_cache,
            get_pins,
            set_pin,
            get_offline_directory,
            #[cfg(windows)]
            choose_offline_directory,
            reset_offline_directory,
            #[cfg(windows)]
            open_offline_directory,
            get_offline_tracks,
            download_track_offline,
            prepare_offline_playlist,
            remove_track_offline,
            read_app_logs,
            clear_app_logs,
            toggle_mini_player,
            show_main_from_mini,
            toggle_current_track_like,
            open_releases_page,
        ])
        .build(tauri::generate_context!())?
        .run(move |app_handle, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                let state = app_handle.state::<AppState>();
                if state.shutdown_finished.load(Ordering::Relaxed) {
                    return;
                }
                api.prevent_exit();
                if !state.exiting.swap(true, Ordering::Relaxed) {
                    let engine = state.engine.clone();
                    let app = app_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        if tokio::time::timeout(Duration::from_secs(20), engine.shutdown())
                            .await
                            .is_err()
                        {
                            warn!("истекло время ожидания остановки движка");
                        }
                        app.state::<AppState>()
                            .shutdown_finished
                            .store(true, Ordering::Relaxed);
                        app.exit(code.unwrap_or(0));
                    });
                }
            }
        });

    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn tray_tooltip_uses_track_and_respects_windows_utf16_limit() {
        assert_eq!(tray_tooltip(None), TRAY_TITLE);
        let mut track = Track {
            title: "Трек".into(),
            ..Track::default()
        };
        track.artists = vec![ym_core::api::models::Artist {
            name: "Исполнитель".into(),
            ..Default::default()
        }];
        assert_eq!(tray_tooltip(Some(&track)), "Исполнитель — Трек");
        track.title = "🎵".repeat(128);
        let tooltip = tray_tooltip(Some(&track));
        assert!(tooltip.starts_with("Исполнитель — 🎵"));
        assert!(tooltip.encode_utf16().count() <= 127);
    }

    #[test]
    fn oauth_accepts_only_the_expected_callback_and_single_matching_state() {
        let good =
            tauri::Url::parse("https://music.yandex.ru/oauth#access_token=example&state=nonce")
                .unwrap();
        assert_eq!(
            token_from_oauth_callback(&good, "nonce").as_deref(),
            Some("example")
        );

        for bad in [
            "http://music.yandex.ru/oauth#access_token=example&state=nonce",
            "https://music.yandex.ru:444/oauth#access_token=example&state=nonce",
            "https://music.yandex.ru.example.org/oauth#access_token=example&state=nonce",
            "https://music.yandex.ru/other#access_token=example&state=nonce",
            "https://music.yandex.ru/oauth#access_token=example",
            "https://music.yandex.ru/oauth#access_token=example&state=wrong",
            "https://music.yandex.ru/oauth?state=nonce#access_token=example&state=wrong",
        ] {
            let url = tauri::Url::parse(bad).unwrap();
            assert!(token_from_oauth_callback(&url, "nonce").is_none(), "{bad}");
        }
    }

    #[test]
    fn smtc_sync_updates_media_position_on_seek_without_spamming_normal_ticks() {
        let mut sync = SmtcSync::default();
        let track = Track {
            id: "1".into(),
            title: "Track".into(),
            ..Track::default()
        };
        let t0 = Instant::now();

        let initial = sync.sync_state(Some(&track), Duration::from_secs(10), false, t0);
        assert!(initial.update_metadata);
        assert_eq!(
            initial.playback,
            Some(MediaPlayback::Playing {
                progress: Some(MediaPosition(Duration::from_secs(10))),
            })
        );

        assert_eq!(
            sync.sync_position(
                Duration::from_millis(10_260),
                t0 + Duration::from_millis(250)
            ),
            None
        );

        assert_eq!(
            sync.sync_position(Duration::from_secs(45), t0 + Duration::from_millis(500)),
            Some(MediaPlayback::Playing {
                progress: Some(MediaPosition(Duration::from_secs(45))),
            })
        );

        let paused = sync.sync_state(
            Some(&track),
            Duration::from_secs(45),
            true,
            t0 + Duration::from_millis(750),
        );
        assert!(!paused.update_metadata);
        assert!(matches!(
            paused.playback,
            Some(MediaPlayback::Paused { .. })
        ));

        assert_eq!(
            sync.sync_position(Duration::from_secs(12), t0 + Duration::from_secs(1)),
            Some(MediaPlayback::Paused {
                progress: Some(MediaPosition(Duration::from_secs(12))),
            })
        );

        let cleared = sync.sync_state(None, Duration::ZERO, true, t0 + Duration::from_secs(2));
        assert_eq!(cleared.playback, Some(MediaPlayback::Stopped));
        assert_eq!(
            sync.sync_position(Duration::from_secs(1), t0 + Duration::from_secs(3)),
            None
        );
    }
}
