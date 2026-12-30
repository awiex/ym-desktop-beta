pub mod dsp;
pub(crate) mod flac;
pub mod queue;
mod stretch;

use std::io::Cursor;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc as std_mpsc;
use std::thread;
use std::time::{Duration, Instant};

use rodio::cpal::traits::{DeviceTrait, HostTrait};
use rodio::cpal::{self, Device, DeviceId, ErrorKind};
use rodio::mixer::Mixer;
use rodio::stream::MixerDeviceSink;
use rodio::{Decoder, DeviceSinkBuilder, Player, Source};
use tokio::sync::mpsc;
use tracing::{error, warn};

use crate::config::EqualizerConfig;
use crate::error::PlayerError;
use dsp::{EqualizerSource, SharedDsp};
pub use flac::FlacBuffer;
use flac::{FlacProgress, FlacSource};
use stretch::{SharedSpeed, StretchProgress, TimeStretchSource};

/// Список доступных устройств вывода звука.
#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceList {
    pub default_device: Option<String>,
    pub devices: Vec<String>,
}

/// Информация о реальном кодеке и битрейте воспроизводимого аудиопотока.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamFormat {
    pub track_id: String,
    pub codec: String,
    pub bitrate_kbps: Option<u32>,
    pub lossless: bool,
}

fn device_display_name(device: &Device) -> Option<String> {
    device
        .description()
        .ok()
        .map(|desc| desc.name().trim().to_owned())
        .filter(|name| !name.is_empty())
}

/// Возвращает доступные системные аудиоустройства вывода и имя устройства по умолчанию.
pub fn list_output_devices() -> AudioDeviceList {
    let host = cpal::default_host();
    let default_device = host
        .default_output_device()
        .and_then(|device| device_display_name(&device));
    let mut devices = Vec::new();
    if let Ok(found) = host.output_devices() {
        for device in found {
            if let Some(name) = device_display_name(&device)
                && !devices.contains(&name)
            {
                devices.push(name);
            }
        }
    }
    if let Some(def) = &default_device
        && !devices.contains(def)
    {
        devices.insert(0, def.clone());
    }
    AudioDeviceList {
        default_device,
        devices,
    }
}

fn normalize_codec_label(raw: &str) -> (&'static str, bool) {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.contains("flac") {
        ("FLAC", true)
    } else if lower.contains("he-aac") || lower.contains("heaac") {
        ("HE-AAC", false)
    } else if lower.contains("aac") {
        ("AAC", false)
    } else if lower.contains("mp3") {
        ("MP3", false)
    } else if lower.contains("ogg") || lower.contains("opus") || lower.contains("vorbis") {
        ("OGG", false)
    } else if lower.contains("wav") || lower.contains("pcm") {
        ("WAV", true)
    } else {
        ("AUDIO", false)
    }
}

fn detect_codec_from_bytes(bytes: &[u8]) -> Option<(&'static str, bool)> {
    if bytes.starts_with(b"fLaC") {
        return Some(("FLAC", true));
    }
    if bytes.starts_with(b"OggS") {
        return Some(("OGG", false));
    }
    if bytes.starts_with(b"RIFF") {
        return Some(("WAV", true));
    }
    if bytes.len() >= 8 && &bytes[4..8] == b"ftyp" {
        let head = &bytes[..bytes.len().min(4096)];
        if head.windows(4).any(|w| w == b"fLaC" || w == b"flac") {
            return Some(("FLAC", true));
        }
        return Some(("AAC", false));
    }
    if bytes.starts_with(b"ID3") {
        return Some(("MP3", false));
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF {
        // MPEG ADTS AAC has layer bits == 00 ((byte1 & 0x06) == 0); MP3/MPEG audio has non-zero layer.
        if (bytes[1] & 0xF6) == 0xF0 {
            return Some(("AAC", false));
        }
        if (bytes[1] & 0xE0) == 0xE0 {
            return Some(("MP3", false));
        }
    }
    None
}

pub fn detect_stream_format(
    track_id: &str,
    bytes: &[u8],
    known_codec: Option<&str>,
    known_bitrate_kbps: Option<u32>,
    duration_ms: Option<u64>,
) -> StreamFormat {
    let (codec, lossless) = known_codec
        .map(normalize_codec_label)
        .filter(|&(label, _)| label != "AUDIO")
        .or_else(|| detect_codec_from_bytes(bytes))
        .unwrap_or(("AUDIO", false));

    let estimated = duration_ms
        .filter(|&ms| ms >= 1000 && !bytes.is_empty())
        .map(|ms| ((bytes.len() as u128 * 8) / u128::from(ms)) as u32)
        .filter(|&kbps| kbps > 0);

    let bitrate_kbps = if lossless {
        known_bitrate_kbps
            .filter(|&kbps| kbps >= 400)
            .or(estimated)
    } else {
        known_bitrate_kbps.filter(|&kbps| kbps > 0).or(estimated)
    };

    StreamFormat {
        track_id: track_id.to_owned(),
        codec: codec.to_owned(),
        bitrate_kbps,
        lossless,
    }
}

/// Команды управления аудиопотоком.
#[derive(Debug)]
pub enum AudioCommand {
    LoadAndPlay {
        playback_id: u64,
        track_id: String,
        bytes: Arc<[u8]>,
        start_paused: bool,
        start_position: Duration,
        duration_hint: Option<Duration>,
    },
    LoadBufferedFlac {
        playback_id: u64,
        track_id: String,
        buffer: Arc<FlacBuffer>,
        start_paused: bool,
        start_position: Duration,
        duration_hint: Option<Duration>,
    },
    PreloadNext {
        playback_id: u64,
        track_id: String,
        bytes: Arc<[u8]>,
        duration_hint: Option<Duration>,
    },
    PromotePreloaded {
        playback_id: u64,
        fade_out: Duration,
    },
    ClearPreload,
    FadeOutStop(Duration),
    SetCrossfade(Duration),
    SetSpeed(f32),
    SetPitch(f32),
    SetSkipSilence(bool),
    Play,
    Pause,
    Seek(Duration),
    SnapshotPosition(tokio::sync::oneshot::Sender<Option<(u64, Duration)>>),
    SetVolume(f32),
    SetOutputDevice(Option<String>),
    Stop,
    Shutdown,
}

/// События, отправляемые аудиопотоком обратно в движок оркестрации.
#[derive(Debug, Clone)]
pub enum PlayerEvent {
    Loaded {
        playback_id: u64,
        is_paused: bool,
        position: Duration,
    },
    Crossfaded {
        outgoing_playback_id: u64,
        new_playback_id: u64,
        position: Duration,
        is_paused: bool,
    },
    Tick {
        playback_id: u64,
        position: Duration,
        is_paused: bool,
    },
    TrackEnded {
        playback_id: u64,
    },
    Error {
        playback_id: u64,
        message: String,
    },
    SeekFailed {
        playback_id: u64,
        message: String,
    },
    OutputUnavailable,
    BufferedFlacFailed {
        playback_id: u64,
    },
}

/// Обёртка над выделенным системным аудиопотоком (`rodio 0.23` + DSP-эквалайзер).
#[derive(Clone)]
pub struct AudioHandle {
    cmd_tx: std_mpsc::Sender<AudioCommand>,
    dsp: Arc<SharedDsp>,
}

impl AudioHandle {
    pub fn spawn(
        initial_eq: EqualizerConfig,
        initial_volume: f32,
        initial_speed: f32,
        preferred_device: Option<String>,
    ) -> Result<(Self, mpsc::Receiver<PlayerEvent>), PlayerError> {
        let (cmd_tx, cmd_rx) = std_mpsc::channel::<AudioCommand>();
        let (evt_tx, evt_rx) = mpsc::channel::<PlayerEvent>(64);

        let dsp = SharedDsp::new(initial_eq);
        let dsp_thread = dsp.clone();

        thread::Builder::new()
            .name("ym-audio-thread".to_owned())
            .spawn(move || {
                AudioLoop::new(
                    dsp_thread,
                    initial_volume,
                    initial_speed,
                    preferred_device,
                    evt_tx,
                )
                .run(cmd_rx)
            })
            .map_err(|e| PlayerError::DeviceInit(e.to_string()))?;
        Ok((Self { cmd_tx, dsp }, evt_rx))
    }

    pub fn send(&self, cmd: AudioCommand) -> Result<(), PlayerError> {
        self.cmd_tx
            .send(cmd)
            .map_err(|_| PlayerError::ChannelClosed)
    }

    pub(crate) fn set_spectrum_enabled(&self, enabled: bool) {
        self.dsp.set_spectrum_enabled(enabled);
    }

    pub(crate) fn wave_spectrum(&self) -> dsp::WaveSpectrum {
        self.dsp.wave_spectrum()
    }

    pub fn update_dsp(&self, config: EqualizerConfig) {
        self.dsp.update(config);
    }
}

struct AudioOutput {
    sink: MixerDeviceSink,
    device_id: Option<DeviceId>,
    device_name: Option<String>,
    failed: Arc<AtomicBool>,
    player: Option<Player>,
    flac_progress: Option<Arc<FlacProgress>>,
    stretch_progress: Option<Arc<StretchProgress>>,
}

impl AudioOutput {
    fn open(
        device: Device,
        device_id: Option<DeviceId>,
        device_name: Option<String>,
    ) -> Result<Self, String> {
        let failed = Arc::new(AtomicBool::new(false));
        let stream_failed = failed.clone();
        let builder = DeviceSinkBuilder::from_device(device)
            .map_err(|error| error.to_string())?
            .with_error_callback(move |error| {
                if matches!(
                    error.kind(),
                    ErrorKind::DeviceNotAvailable
                        | ErrorKind::StreamInvalidated
                        | ErrorKind::HostUnavailable
                ) {
                    stream_failed.store(true, Ordering::Release);
                }
                warn!("ошибка системного аудиовыхода: {error}");
            });
        let sink = builder
            .open_sink_or_fallback()
            .map_err(|error| error.to_string())?;
        Ok(Self {
            sink,
            device_id,
            device_name,
            failed,
            player: None,
            flac_progress: None,
            stretch_progress: None,
        })
    }

    fn set_player(
        &mut self,
        player: Option<(Player, Option<Arc<FlacProgress>>, Arc<StretchProgress>)>,
    ) {
        if let Some(old) = self.player.take() {
            old.stop();
        }
        self.flac_progress = None;
        self.stretch_progress = None;
        if let Some((player, progress, stretch_progress)) = player {
            self.player = Some(player);
            self.flac_progress = progress;
            self.stretch_progress = Some(stretch_progress);
        }
    }

    fn take_player(&mut self) -> Option<Player> {
        self.flac_progress = None;
        self.stretch_progress = None;
        self.player.take()
    }
}

struct Playback {
    id: u64,
    track_id: String,
    data: AudioData,
    offset: Duration,
    paused: bool,
    loaded: bool,
    duration: Option<Duration>,
}

struct PreparedTrack {
    playback: Playback,
    player: Option<(Player, Arc<StretchProgress>)>,
}

struct FadingOut {
    player: Player,
    elapsed: Duration,
    duration: Duration,
    start_scale: f32,
}

struct FadeInState {
    elapsed: Duration,
    duration: Duration,
}

enum AudioData {
    Complete(Arc<[u8]>),
    Buffered(Arc<FlacBuffer>),
}

impl Playback {
    fn make_player(
        &mut self,
        mixer: &Mixer,
        dsp: &Arc<SharedDsp>,
        volume: f32,
        speed: &SharedSpeed,
        position: Duration,
    ) -> Result<(Player, Option<Arc<FlacProgress>>, Arc<StretchProgress>), StartError> {
        let player = Player::connect_new(mixer);
        if self.paused {
            player.pause();
        }
        player.set_volume(volume);
        let complete = match &self.data {
            AudioData::Complete(bytes) => Some(bytes.clone()),
            AudioData::Buffered(buffer) => buffer.complete_bytes(),
        };
        if let Some(bytes) = complete {
            let mut source = decode_track(bytes).map_err(StartError::Decode)?;
            if let Some(total) = source.total_duration() {
                self.duration = Some(total);
            }
            if !position.is_zero() {
                source.try_seek(position).map_err(StartError::Seek)?;
            }
            let (stretched, stretch_progress) = TimeStretchSource::new(source, speed.clone());
            player.append(EqualizerSource::new(stretched, dsp.clone()));
            Ok((player, None, stretch_progress))
        } else if let AudioData::Buffered(buffer) = &self.data {
            let (source, progress) =
                FlacSource::open(buffer.clone(), position).map_err(StartError::Buffer)?;
            if let Some(total) = source.total_duration() {
                self.duration = Some(total);
            }
            let (stretched, stretch_progress) = TimeStretchSource::new(source, speed.clone());
            player.append(EqualizerSource::new(stretched, dsp.clone()));
            Ok((player, Some(progress), stretch_progress))
        } else {
            unreachable!("complete audio has bytes")
        }
    }
}

#[derive(Debug, thiserror::Error)]
enum StartError {
    #[error("{0}")]
    Decode(rodio::decoder::DecoderError),
    #[error("{0}")]
    Seek(rodio::source::SeekError),
    #[error("{0}")]
    Buffer(std::io::Error),
}

struct AudioLoop {
    output: Option<AudioOutput>,
    playback: Option<Playback>,
    prepared: Option<PreparedTrack>,
    fading_out: Vec<FadingOut>,
    fade_in: Option<FadeInState>,
    crossfade: Duration,
    dsp: Arc<SharedDsp>,
    volume: f32,
    speed: SharedSpeed,
    preferred_device: Option<String>,
    force_device_reopen: bool,
    events: mpsc::Sender<PlayerEvent>,
    next_device_check: Instant,
    unavailable_reported: bool,
    last_tick: Instant,
}

impl AudioLoop {
    fn new(
        dsp: Arc<SharedDsp>,
        volume: f32,
        speed: f32,
        preferred_device: Option<String>,
        events: mpsc::Sender<PlayerEvent>,
    ) -> Self {
        Self {
            output: None,
            playback: None,
            prepared: None,
            fading_out: Vec::new(),
            fade_in: None,
            crossfade: Duration::from_secs(crate::settings::DEFAULT_CROSSFADE_SECS as u64),
            dsp,
            volume: volume.clamp(0.0, 2.0),
            speed: SharedSpeed::new(speed),
            preferred_device: preferred_device
                .map(|name| name.trim().to_owned())
                .filter(|name| !name.is_empty()),
            force_device_reopen: false,
            events,
            next_device_check: Instant::now(),
            unavailable_reported: false,
            last_tick: Instant::now(),
        }
    }

    fn poll_interval_ms(&self) -> u64 {
        if !self.fading_out.is_empty() || self.fade_in.is_some() {
            return 25;
        }
        if self.playback.as_ref().is_some_and(|track| !track.loaded) {
            return 40;
        }
        if self.prepared.is_some()
            && self
                .playback
                .as_ref()
                .is_some_and(|track| track.loaded && !track.paused)
            && let Some(total) = self.playback.as_ref().and_then(|track| track.duration)
            && let Some((_, pos)) = self.position()
        {
            let remaining = total.saturating_sub(pos);
            let window = self.crossfade.saturating_add(Duration::from_millis(600));
            if remaining <= window {
                return 30;
            }
        }
        250
    }

    fn current_fade_in_scale(&self) -> f32 {
        let Some(fade_in) = &self.fade_in else {
            return 1.0;
        };
        if fade_in.duration.is_zero() {
            return 1.0;
        }
        (fade_in.elapsed.as_secs_f32() / fade_in.duration.as_secs_f32()).clamp(0.0, 1.0)
    }

    fn apply_volumes(&mut self) {
        let active_vol = self.volume * self.current_fade_in_scale();
        if let Some(player) = self
            .output
            .as_ref()
            .and_then(|output| output.player.as_ref())
        {
            player.set_volume(active_vol);
        }
        for item in &self.fading_out {
            let p = if item.duration.is_zero() {
                1.0
            } else {
                (item.elapsed.as_secs_f32() / item.duration.as_secs_f32()).clamp(0.0, 1.0)
            };
            let gain = item.start_scale * (1.0 - p);
            item.player.set_volume(self.volume * gain);
        }
    }

    fn advance_fades(&mut self, dt: Duration) {
        let paused = self
            .playback
            .as_ref()
            .is_some_and(|track| track.paused);
        if !paused {
            if let Some(fade_in) = self.fade_in.as_mut() {
                fade_in.elapsed = fade_in.elapsed.saturating_add(dt);
                if fade_in.elapsed >= fade_in.duration {
                    self.fade_in = None;
                }
            }
            for item in &mut self.fading_out {
                item.elapsed = item.elapsed.saturating_add(dt);
            }
        }
        self.apply_volumes();
        let mut idx = 0;
        while idx < self.fading_out.len() {
            let finished = self.fading_out[idx].duration.is_zero()
                || self.fading_out[idx].elapsed >= self.fading_out[idx].duration
                || self.fading_out[idx].player.empty();
            if finished {
                let item = self.fading_out.swap_remove(idx);
                item.player.stop();
            } else {
                idx += 1;
            }
        }
    }

    fn fade_out_active(&mut self, duration: Duration) {
        let start_scale = self.current_fade_in_scale();
        self.fade_in = None;
        let Some(track) = self.playback.take() else {
            return;
        };
        let Some(output) = self.output.as_mut() else {
            return;
        };
        let Some(player) = output.take_player() else {
            return;
        };
        if duration.is_zero() || track.paused || player.empty() {
            player.stop();
        } else {
            player.set_volume(self.volume * start_scale);
            self.fading_out.push(FadingOut {
                player,
                elapsed: Duration::ZERO,
                duration,
                start_scale,
            });
        }
    }

    fn run(mut self, commands: std_mpsc::Receiver<AudioCommand>) {
        self.last_tick = Instant::now();
        loop {
            self.check_output();
            let interval = self.poll_interval_ms();
            match commands.recv_timeout(Duration::from_millis(interval)) {
                Ok(command) => {
                    if !self.handle(command) {
                        break;
                    }
                    while let Ok(command) = commands.try_recv() {
                        if !self.handle(command) {
                            return;
                        }
                    }
                }
                Err(std_mpsc::RecvTimeoutError::Timeout) => {}
                Err(std_mpsc::RecvTimeoutError::Disconnected) => break,
            }
            let now = Instant::now();
            let dt = now.saturating_duration_since(self.last_tick);
            self.last_tick = now;
            self.advance_fades(dt);
            self.notify_loaded();
            if self
                .output
                .as_ref()
                .and_then(|output| output.flac_progress.as_ref())
                .is_some_and(|progress| progress.failed())
            {
                let position = self.position();
                if let Some(output) = self.output.as_mut() {
                    output.set_player(None);
                }
                self.fade_in = None;
                if let Some((playback_id, position)) = position {
                    if let Some(track) = self.playback.as_mut() {
                        track.offset = position;
                    }
                    self.send_position(true);
                    let _ = self
                        .events
                        .blocking_send(PlayerEvent::BufferedFlacFailed { playback_id });
                }
            }
            if !self.maybe_start_crossfade() {
                if self
                    .output
                    .as_ref()
                    .and_then(|output| output.player.as_ref())
                    .is_some_and(Player::empty)
                {
                    if let Some(track) = self.playback.take() {
                        self.fade_in = None;
                        if !self.promote_on_natural_end(track.id) {
                            if let Some(output) = self.output.as_mut() {
                                output.set_player(None);
                            }
                            let _ = self.events.blocking_send(PlayerEvent::TrackEnded {
                                playback_id: track.id,
                            });
                        }
                    } else if let Some(output) = self.output.as_mut() {
                        output.set_player(None);
                    }
                } else if self.output.is_some() {
                    self.send_position(false);
                }
            }
        }
    }

    fn position(&self) -> Option<(u64, Duration)> {
        let track = self.playback.as_ref()?;
        let elapsed = self.output.as_ref().map_or(Duration::ZERO, |output| {
            if let Some(progress) = &output.stretch_progress {
                progress.elapsed()
            } else if let Some(progress) = &output.flac_progress {
                progress.elapsed()
            } else {
                output
                    .player
                    .as_ref()
                    .map_or(Duration::ZERO, Player::get_pos)
            }
        });
        Some((track.id, track.offset + elapsed))
    }

    fn send_position(&self, immediate: bool) {
        if let Some(track) = self.playback.as_ref().filter(|track| track.loaded)
            && let Some((playback_id, position)) = self.position()
        {
            let event = PlayerEvent::Tick {
                playback_id,
                position,
                is_paused: track.paused,
            };
            if immediate {
                let _ = self.events.blocking_send(event);
            } else {
                let _ = self.events.try_send(event);
            }
        }
    }

    fn check_output(&mut self) {
        let failed = self
            .output
            .as_ref()
            .is_some_and(|output| output.failed.load(Ordering::Acquire));
        let now = Instant::now();
        if !failed && !self.force_device_reopen && now < self.next_device_check {
            return;
        }
        self.next_device_check = now + Duration::from_secs(1);
        if failed {
            self.detach_output();
        }
        let host = cpal::default_host();
        let device = self
            .preferred_device
            .as_deref()
            .and_then(|target_name| {
                host.output_devices().ok().and_then(|mut devices| {
                    devices.find(|dev| device_display_name(dev).as_deref() == Some(target_name))
                })
            })
            .or_else(|| host.default_output_device());
        let device_id = device.as_ref().and_then(|device| device.id().ok());
        let device_name = device.as_ref().and_then(device_display_name);
        if !self.force_device_reopen
            && let Some(output) = self.output.as_ref()
        {
            let same_device = match (&output.device_id, &device_id) {
                (Some(current), Some(next)) => current == next,
                _ => output.device_name == device_name,
            };
            if same_device {
                return;
            }
        }
        self.force_device_reopen = false;
        if let Some(device) = device {
            match AudioOutput::open(device, device_id, device_name) {
                Ok(output) => {
                    self.detach_output();
                    self.output = Some(output);
                    self.unavailable_reported = false;
                    self.attach_track();
                    self.attach_prepared();
                    return;
                }
                Err(error) => tracing::debug!("не удалось открыть аудиовыход: {error}"),
            }
        }
        if self.output.is_none() && self.playback.is_some() && !self.unavailable_reported {
            self.unavailable_reported = true;
            let _ = self.events.blocking_send(PlayerEvent::OutputUnavailable);
        }
    }

    fn detach_output(&mut self) {
        if let Some((_, position)) = self.position()
            && let Some(track) = self.playback.as_mut()
        {
            track.offset = position;
        }
        for item in self.fading_out.drain(..) {
            item.player.stop();
        }
        self.fade_in = None;
        if let Some(prep) = self.prepared.as_mut() {
            prep.player = None;
        }
        self.output = None;
    }

    fn attach_prepared(&mut self) {
        let (Some(prep), Some(output)) = (self.prepared.as_mut(), self.output.as_mut()) else {
            return;
        };
        if prep.player.is_some() {
            return;
        }
        match prep.playback.make_player(
            output.sink.mixer(),
            &self.dsp,
            0.0,
            &self.speed,
            Duration::ZERO,
        ) {
            Ok((player, _, stretch_progress)) => {
                player.pause();
                player.set_volume(0.0);
                prep.player = Some((player, stretch_progress));
            }
            Err(error) => {
                warn!(
                    "не удалось предзагрузить следующий трек {}: {error}",
                    prep.playback.track_id
                );
                self.prepared = None;
            }
        }
    }

    fn attach_track(&mut self) {
        let active_vol = self.volume * self.current_fade_in_scale();
        let (Some(track), Some(output)) = (self.playback.as_mut(), self.output.as_mut()) else {
            return;
        };
        let mut start =
            track.make_player(output.sink.mixer(), &self.dsp, active_vol, &self.speed, track.offset);
        if let Err(StartError::Seek(error)) = start {
            let _ = self.events.blocking_send(PlayerEvent::SeekFailed {
                playback_id: track.id,
                message: format!("не удалось восстановить позицию трека: {error}"),
            });
            track.offset = Duration::ZERO;
            start = track.make_player(output.sink.mixer(), &self.dsp, active_vol, &self.speed, track.offset);
        }
        match start {
            Ok(player) => {
                output.set_player(Some(player));
                self.notify_loaded();
            }
            Err(error) => {
                let message = error.to_string();
                error!("ошибка декодирования трека {}: {message}", track.track_id);
                let event = if matches!(track.data, AudioData::Buffered(_)) {
                    PlayerEvent::BufferedFlacFailed {
                        playback_id: track.id,
                    }
                } else {
                    PlayerEvent::Error {
                        playback_id: track.id,
                        message,
                    }
                };
                let _ = self.events.blocking_send(event);
                self.playback = None;
                output.set_player(None);
            }
        }
    }

    fn notify_loaded(&mut self) {
        let Some(output) = self
            .output
            .as_ref()
            .filter(|output| output.player.is_some())
        else {
            return;
        };
        let Some(track) = self.playback.as_mut().filter(|track| !track.loaded) else {
            return;
        };
        if output
            .flac_progress
            .as_ref()
            .is_some_and(|progress| !progress.ready())
        {
            return;
        }
        track.loaded = true;
        let _ = self.events.blocking_send(PlayerEvent::Loaded {
            playback_id: track.id,
            is_paused: track.paused,
            position: track.offset,
        });
    }

    fn load_track(
        &mut self,
        playback_id: u64,
        track_id: String,
        data: AudioData,
        paused: bool,
        offset: Duration,
        duration: Option<Duration>,
    ) {
        self.fade_in = None;
        if let Some(output) = self.output.as_mut() {
            output.set_player(None);
        }
        self.playback = Some(Playback {
            id: playback_id,
            track_id,
            data,
            offset,
            paused,
            loaded: false,
            duration,
        });
        self.attach_track();
    }

    fn maybe_start_crossfade(&mut self) -> bool {
        if self.crossfade.is_zero() || self.fade_in.is_some() || self.prepared.is_none() {
            return false;
        }
        let Some(track) = self
            .playback
            .as_ref()
            .filter(|track| track.loaded && !track.paused)
        else {
            return false;
        };
        let Some(total) = track.duration else {
            return false;
        };
        if total <= self.crossfade + Duration::from_secs(2) {
            return false;
        }
        let Some((_, position)) = self.position() else {
            return false;
        };
        let remaining = total.saturating_sub(position);
        if remaining > self.crossfade || remaining < Duration::from_millis(120) {
            return false;
        }
        let cf_duration = self.crossfade.min(remaining);
        let Some(mut prep) = self.prepared.take() else {
            return false;
        };
        let Some(outgoing) = self.playback.take() else {
            self.prepared = Some(prep);
            return false;
        };
        if let Some(output) = self.output.as_mut()
            && let Some(old_player) = output.take_player()
        {
            old_player.set_volume(self.volume);
            self.fading_out.push(FadingOut {
                player: old_player,
                elapsed: Duration::ZERO,
                duration: cf_duration,
                start_scale: 1.0,
            });
        }
        prep.playback.paused = false;
        prep.playback.loaded = true;
        let new_id = prep.playback.id;
        self.playback = Some(prep.playback);
        if let Some((next_player, stretch_progress)) = prep.player.take()
            && let Some(output) = self.output.as_mut()
        {
            next_player.set_volume(0.0);
            next_player.play();
            output.player = Some(next_player);
            output.stretch_progress = Some(stretch_progress);
            output.flac_progress = None;
            self.fade_in = Some(FadeInState {
                elapsed: Duration::ZERO,
                duration: cf_duration,
            });
        } else {
            self.fade_in = Some(FadeInState {
                elapsed: Duration::ZERO,
                duration: cf_duration,
            });
            self.attach_track();
            if self.playback.is_none() {
                self.fade_in = None;
                return false;
            }
        }
        let _ = self.events.blocking_send(PlayerEvent::Crossfaded {
            outgoing_playback_id: outgoing.id,
            new_playback_id: new_id,
            position: Duration::ZERO,
            is_paused: false,
        });
        true
    }

    fn promote_on_natural_end(&mut self, outgoing_id: u64) -> bool {
        let Some(mut prep) = self.prepared.take() else {
            return false;
        };
        prep.playback.paused = false;
        prep.playback.loaded = true;
        let new_id = prep.playback.id;
        self.playback = Some(prep.playback);
        if let Some((next_player, stretch_progress)) = prep.player.take()
            && let Some(output) = self.output.as_mut()
        {
            next_player.set_volume(self.volume);
            next_player.play();
            output.set_player(Some((next_player, None, stretch_progress)));
        } else {
            self.attach_track();
            if self.playback.is_none() {
                return false;
            }
        }
        let _ = self.events.blocking_send(PlayerEvent::Crossfaded {
            outgoing_playback_id: outgoing_id,
            new_playback_id: new_id,
            position: Duration::ZERO,
            is_paused: false,
        });
        true
    }

    fn promote_preloaded(&mut self, expected_id: u64, fade_out: Duration) {
        let Some(mut prep) = self
            .prepared
            .take()
            .filter(|prep| prep.playback.id == expected_id)
        else {
            return;
        };
        self.fade_out_active(fade_out);
        prep.playback.paused = false;
        prep.playback.loaded = true;
        let new_id = prep.playback.id;
        self.playback = Some(prep.playback);
        if let Some((next_player, stretch_progress)) = prep.player.take()
            && let Some(output) = self.output.as_mut()
        {
            next_player.set_volume(self.volume);
            next_player.play();
            output.player = Some(next_player);
            output.stretch_progress = Some(stretch_progress);
            output.flac_progress = None;
            let _ = self.events.blocking_send(PlayerEvent::Loaded {
                playback_id: new_id,
                is_paused: false,
                position: Duration::ZERO,
            });
        } else {
            if let Some(playback) = self.playback.as_mut() {
                playback.loaded = false;
            }
            self.attach_track();
        }
    }

    fn handle(&mut self, command: AudioCommand) -> bool {
        match command {
            AudioCommand::LoadAndPlay {
                playback_id,
                track_id,
                bytes,
                start_paused,
                start_position,
                duration_hint,
            } => self.load_track(
                playback_id,
                track_id,
                AudioData::Complete(bytes),
                start_paused,
                start_position,
                duration_hint,
            ),
            AudioCommand::LoadBufferedFlac {
                playback_id,
                track_id,
                buffer,
                start_paused,
                start_position,
                duration_hint,
            } => {
                self.load_track(
                    playback_id,
                    track_id,
                    AudioData::Buffered(buffer),
                    start_paused,
                    start_position,
                    duration_hint,
                );
            }
            AudioCommand::PreloadNext {
                playback_id,
                track_id,
                bytes,
                duration_hint,
            } => {
                self.prepared = Some(PreparedTrack {
                    playback: Playback {
                        id: playback_id,
                        track_id,
                        data: AudioData::Complete(bytes),
                        offset: Duration::ZERO,
                        paused: true,
                        loaded: true,
                        duration: duration_hint,
                    },
                    player: None,
                });
                self.attach_prepared();
            }
            AudioCommand::PromotePreloaded {
                playback_id,
                fade_out,
            } => {
                self.promote_preloaded(playback_id, fade_out);
            }
            AudioCommand::ClearPreload => {
                self.prepared = None;
            }
            AudioCommand::FadeOutStop(fade_out) => {
                self.prepared = None;
                self.fade_out_active(fade_out);
            }
            AudioCommand::SetCrossfade(duration) => {
                self.crossfade = duration;
            }
            AudioCommand::SetSpeed(speed) => {
                self.speed.set(speed);
            }
            AudioCommand::SetPitch(semitones) => {
                self.speed.set_pitch(semitones);
            }
            AudioCommand::SetSkipSilence(enabled) => {
                self.speed.set_skip_silence(enabled);
            }
            AudioCommand::Play | AudioCommand::Pause => {
                let paused = matches!(command, AudioCommand::Pause);
                if let Some(track) = self.playback.as_mut() {
                    track.paused = paused;
                }
                if let Some(player) = self
                    .output
                    .as_ref()
                    .and_then(|output| output.player.as_ref())
                {
                    if paused {
                        player.pause();
                    } else {
                        player.play();
                    }
                }
                for item in &self.fading_out {
                    if paused {
                        item.player.pause();
                    } else {
                        item.player.play();
                    }
                }
                self.send_position(true);
            }
            AudioCommand::Seek(position) => {
                let Some(mut track) = self.playback.take() else {
                    return true;
                };
                for item in self.fading_out.drain(..) {
                    item.player.stop();
                }
                self.fade_in = None;
                if let Some(output) = self.output.as_mut() {
                    match track.make_player(
                        output.sink.mixer(),
                        &self.dsp,
                        self.volume,
                        &self.speed,
                        position,
                    ) {
                        Ok(player) => output.set_player(Some(player)),
                        Err(error) => {
                            let _ = self.events.blocking_send(PlayerEvent::SeekFailed {
                                playback_id: track.id,
                                message: format!("не удалось перемотать трек: {error}"),
                            });
                            self.playback = Some(track);
                            return true;
                        }
                    }
                }
                track.offset = position;
                self.playback = Some(track);
                self.send_position(true);
            }
            AudioCommand::SnapshotPosition(reply) => {
                let _ = reply.send(self.position());
            }
            AudioCommand::SetVolume(volume) => {
                self.volume = volume.clamp(0.0, 2.0);
                self.apply_volumes();
            }
            AudioCommand::SetOutputDevice(device_name) => {
                let normalized = device_name
                    .map(|name| name.trim().to_owned())
                    .filter(|name| !name.is_empty());
                if self.preferred_device != normalized {
                    self.preferred_device = normalized;
                    self.force_device_reopen = true;
                    self.next_device_check = Instant::now();
                    self.check_output();
                }
            }
            AudioCommand::Stop => {
                self.playback = None;
                self.prepared = None;
                self.fade_in = None;
                for item in self.fading_out.drain(..) {
                    item.player.stop();
                }
                if let Some(output) = self.output.as_mut() {
                    output.set_player(None);
                }
            }
            AudioCommand::Shutdown => return false,
        }
        true
    }
}

pub(crate) fn decode_track(
    bytes: Arc<[u8]>,
) -> Result<Decoder<Cursor<Arc<[u8]>>>, rodio::decoder::DecoderError> {
    let byte_len = bytes.len() as u64;
    // Rodio needs the length to expose the Cursor as seekable to Symphonia.
    Decoder::builder()
        .with_data(Cursor::new(bytes))
        .with_byte_len(byte_len)
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::Source;

    #[test]
    fn audio_load_restores_position_before_releasing_pause() {
        let mut frame = [0; 417];
        frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0xc0]);
        let dsp = SharedDsp::new(EqualizerConfig::default());
        let start = Duration::from_secs(2);
        let mut track = Playback {
            id: 1,
            track_id: "1".into(),
            data: AudioData::Complete(frame.repeat(160).into()),
            offset: start,
            paused: true,
            loaded: false,
            duration: None,
        };
        let (mixer, _output) = rodio::mixer::mixer(
            rodio::ChannelCount::MIN,
            rodio::SampleRate::new(44_100).unwrap(),
        );
        let (player, _, _) = track
            .make_player(&mixer, &dsp, 0.3, &SharedSpeed::new(1.0), start)
            .unwrap();
        assert!(player.is_paused());
        assert_eq!(player.volume(), 0.3);
        assert!(track.duration.is_some());
    }

    #[test]
    fn in_memory_mp3_can_seek_forward_and_backward() {
        // Silent MPEG-1 Layer III frames, mono, 128 kbps at 44.1 kHz.
        let mut frame = [0; 417];
        frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0xc0]);
        let mut decoder = decode_track(frame.repeat(160).into()).expect("decode silent MP3");
        decoder
            .try_seek(Duration::from_secs(3))
            .expect("seek forward");
        assert!(decoder.next().is_some());
        decoder
            .try_seek(Duration::from_millis(250))
            .expect("seek backward");
        assert!(decoder.next().is_some());
    }

    #[test]
    fn playback_accepts_controls_when_the_output_is_disconnected() {
        let (sender, _receiver) = mpsc::channel(4);
        let mut audio = AudioLoop::new(SharedDsp::new(EqualizerConfig::default()), 0.5, 1.0, None, sender);
        audio.load_track(
            3,
            "track".into(),
            AudioData::Complete(Arc::from([])),
            false,
            Duration::from_secs(1),
            None,
        );
        audio.handle(AudioCommand::Pause);
        audio.handle(AudioCommand::Seek(Duration::from_millis(750)));
        audio.handle(AudioCommand::SetVolume(0.7));
        assert_eq!(audio.position(), Some((3, Duration::from_millis(750))));
        assert!(audio.playback.as_ref().unwrap().paused);
        assert_eq!(audio.volume, 0.7);
        audio.handle(AudioCommand::Stop);
        assert!(audio.position().is_none());
    }

    #[test]
    fn preload_crossfade_and_manual_promote_stay_within_volume_limits() {
        let mut frame = [0; 417];
        frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0xc0]);
        let mp3_bytes: Arc<[u8]> = frame.repeat(400).into();
        let dsp = SharedDsp::new(EqualizerConfig::default());
        let (mixer, _output) = rodio::mixer::mixer(
            rodio::ChannelCount::MIN,
            rodio::SampleRate::new(44_100).unwrap(),
        );
        let (sender, receiver) = mpsc::channel(16);
        let mut audio = AudioLoop::new(dsp.clone(), 0.6, 1.0, None, sender);

        let mut p1 = Playback {
            id: 1,
            track_id: "t1".into(),
            data: AudioData::Complete(mp3_bytes.clone()),
            offset: Duration::ZERO,
            paused: false,
            loaded: true,
            duration: Some(Duration::from_secs(10)),
        };
        let speed = SharedSpeed::new(1.0);
        let (player1, _, _) = p1
            .make_player(&mixer, &dsp, 0.6, &speed, Duration::ZERO)
            .unwrap();
        let mut p2 = Playback {
            id: 2,
            track_id: "t2".into(),
            data: AudioData::Complete(mp3_bytes),
            offset: Duration::ZERO,
            paused: true,
            loaded: true,
            duration: Some(Duration::from_secs(10)),
        };
        let (player2, _, sp2) = p2
            .make_player(&mixer, &dsp, 0.0, &speed, Duration::ZERO)
            .unwrap();

        audio.playback = Some(p1);
        audio.prepared = Some(PreparedTrack {
            playback: p2,
            player: Some((player2, sp2)),
        });
        audio.handle(AudioCommand::SetCrossfade(Duration::from_secs(4)));
        audio.fade_in = Some(FadeInState {
            elapsed: Duration::from_secs(1),
            duration: Duration::from_secs(4),
        });
        audio.fading_out.push(FadingOut {
            player: player1,
            elapsed: Duration::from_secs(1),
            duration: Duration::from_secs(4),
            start_scale: 1.0,
        });
        audio.apply_volumes();
        let out_vol = audio.fading_out[0].player.volume();
        let in_scale = audio.current_fade_in_scale();
        assert!((in_scale - 0.25).abs() < 1e-4);
        assert!(((out_vol / 0.6) + in_scale - 1.0).abs() < 1e-4);

        // Changing master volume mid-crossfade scales outgoing proportionally within limit.
        audio.handle(AudioCommand::SetVolume(0.4));
        let scaled_out = audio.fading_out[0].player.volume();
        assert!((scaled_out - 0.4 * 0.75).abs() < 1e-4);

        // Manual promote switches immediately to preloaded track.
        let _ = &receiver;
        audio.promote_preloaded(2, Duration::from_millis(250));
        let active = audio.playback.as_ref().unwrap();
        assert_eq!(active.id, 2);
        assert!(!active.paused);
        assert!(audio.fade_in.is_none());
        assert!(audio.prepared.is_none());
    }

    #[test]
    fn detect_stream_format_identifies_flac_and_mp3_bitrates() {
        let mut flac = b"fLaC".to_vec();
        flac.resize(2_850_000, 0);
        let flac_fmt = detect_stream_format("1", &flac, Some("flac"), None, Some(20_000));
        assert_eq!(flac_fmt.codec, "FLAC");
        assert!(flac_fmt.lossless);
        assert_eq!(flac_fmt.bitrate_kbps, Some(1140));

        let mp3 = vec![0xff, 0xfb, 0x90, 0xc0];
        let mp3_fmt = detect_stream_format("2", &mp3, Some("mp3"), Some(320), Some(180_000));
        assert_eq!(mp3_fmt.codec, "MP3");
        assert!(!mp3_fmt.lossless);
        assert_eq!(mp3_fmt.bitrate_kbps, Some(320));
    }
}
