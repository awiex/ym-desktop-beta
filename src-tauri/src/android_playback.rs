use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime, Wry};
use ym_core::{AppCommand, EngineHandle, PlaybackPhase, Track, YandexMusicClient};

struct PlaybackPlugin<R: Runtime>(PluginHandle<R>);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("android-playback")
        .setup(|app, api| {
            let plugin =
                api.register_android_plugin("ru.awiex.yandexmusic.beta", "PlaybackPlugin")?;
            app.manage(PlaybackPlugin(plugin));
            Ok(())
        })
        .build()
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Transport {
    Play,
    Pause,
    Next,
    Previous,
    Seek {
        #[serde(rename = "positionMs")]
        position_ms: u64,
    },
}

#[derive(Serialize)]
struct Connect {
    transport: Channel,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlaybackSnapshot<'a> {
    track_id: Option<&'a str>,
    title: Option<&'a str>,
    artist: Option<String>,
    cover_url: Option<String>,
    duration_ms: u64,
    position_ms: u64,
    phase: PlaybackPhase,
    play_when_ready: bool,
}

pub struct MediaSync {
    transport: Channel,
    connected: bool,
    position: Option<(Duration, Option<Instant>)>,
}

impl MediaSync {
    pub fn new(engine: EngineHandle) -> Self {
        let (commands, mut receiver) = tokio::sync::mpsc::unbounded_channel();
        tauri::async_runtime::spawn(async move {
            while let Some(command) = receiver.recv().await {
                if engine.send(command).await.is_err() {
                    break;
                }
            }
        });
        let transport = Channel::new(move |message| {
            let command = match message.deserialize::<Transport>()? {
                Transport::Play => AppCommand::Play,
                Transport::Pause => AppCommand::Pause,
                Transport::Next => AppCommand::Next,
                Transport::Previous => AppCommand::Prev,
                Transport::Seek { position_ms } => {
                    AppCommand::Seek(Duration::from_millis(position_ms))
                }
            };
            let _ = commands.send(command);
            Ok(())
        });
        Self {
            transport,
            connected: false,
            position: None,
        }
    }

    pub async fn state(
        &mut self,
        app: &AppHandle,
        track: Option<&Track>,
        position: Duration,
        phase: PlaybackPhase,
        play_when_ready: bool,
    ) {
        self.position =
            matches!(phase, PlaybackPhase::Playing | PlaybackPhase::Paused).then(|| {
                (
                    position,
                    (phase == PlaybackPhase::Playing).then(Instant::now),
                )
            });
        let plugin = app.state::<PlaybackPlugin<Wry>>();
        if !self.connected {
            let init = Connect {
                transport: self.transport.clone(),
            };
            if let Err(error) = plugin
                .0
                .run_mobile_plugin_async::<()>("connect", init)
                .await
            {
                tracing::warn!("Android media controls unavailable: {error}");
                return;
            }
            self.connected = true;
        }

        let snapshot = PlaybackSnapshot {
            track_id: track.map(|track| track.id.as_str()),
            title: track.map(|track| track.title.as_str()),
            artist: track.map(Track::artists_display),
            cover_url: track
                .and_then(|track| {
                    track
                        .cover_uri
                        .as_deref()
                        .or_else(|| track.albums.first()?.cover_uri.as_deref())
                })
                .map(|uri| YandexMusicClient::format_cover_url(uri, Some(200)))
                .filter(|url| !url.is_empty()),
            duration_ms: track
                .and_then(|track| track.duration_ms)
                .unwrap_or_default(),
            position_ms: position.as_millis() as u64,
            phase,
            play_when_ready,
        };
        if let Err(error) = plugin
            .0
            .run_mobile_plugin_async::<()>("publish", snapshot)
            .await
        {
            tracing::warn!("Android media state unavailable: {error}");
        }
    }

    pub async fn position(&mut self, app: &AppHandle, position: Duration) {
        let Some((base, since)) = self.position else {
            return;
        };
        // Android extrapolates the clock from the last sample. Send corrections for seeks
        // and buffering drift, without waking the service for every audio tick.
        if since.map_or(position == base, |since| {
            (base + since.elapsed()).abs_diff(position) < Duration::from_secs(1)
        }) {
            return;
        }
        self.position = Some((position, since.map(|_| Instant::now())));
        let plugin = app.state::<PlaybackPlugin<Wry>>();
        let payload = serde_json::json!({ "positionMs": position.as_millis() as u64 });
        let _ = plugin
            .0
            .run_mobile_plugin_async::<()>("updatePosition", payload)
            .await;
    }
}

pub async fn live_updates_settings(app: &AppHandle) -> Result<(), String> {
    app.state::<PlaybackPlugin<Wry>>()
        .0
        .run_mobile_plugin_async("liveUpdatesSettings", ())
        .await
        .map_err(|error| error.to_string())
}
