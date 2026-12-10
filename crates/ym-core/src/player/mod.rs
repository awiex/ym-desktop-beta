pub mod dsp;
pub(crate) mod flac;
pub mod queue;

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

/// Команды управления аудиопотоком.
#[derive(Debug)]
pub enum AudioCommand {
    LoadAndPlay {
        playback_id: u64,
        track_id: String,
        bytes: Arc<[u8]>,
        start_paused: bool,
        start_position: Duration,
    },
    LoadBufferedFlac {
        playback_id: u64,
        track_id: String,
        buffer: Arc<FlacBuffer>,
        start_paused: bool,
        start_position: Duration,
    },
    Play,
    Pause,
    Seek(Duration),
    SnapshotPosition(tokio::sync::oneshot::Sender<Option<(u64, Duration)>>),
    SetVolume(f32),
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
    ) -> Result<(Self, mpsc::Receiver<PlayerEvent>), PlayerError> {
        let (cmd_tx, cmd_rx) = std_mpsc::channel::<AudioCommand>();
        let (evt_tx, evt_rx) = mpsc::channel::<PlayerEvent>(64);

        let dsp = SharedDsp::new(initial_eq);
        let dsp_thread = dsp.clone();

        thread::Builder::new()
            .name("ym-audio-thread".to_owned())
            .spawn(move || AudioLoop::new(dsp_thread, initial_volume, evt_tx).run(cmd_rx))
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
    failed: Arc<AtomicBool>,
    player: Option<Player>,
    flac_progress: Option<Arc<FlacProgress>>,
}

impl AudioOutput {
    fn open(device: Device, device_id: Option<DeviceId>) -> Result<Self, String> {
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
            failed,
            player: None,
            flac_progress: None,
        })
    }

    fn set_player(&mut self, player: Option<(Player, Option<Arc<FlacProgress>>)>) {
        if let Some(old) = self.player.take() {
            old.stop();
        }
        self.flac_progress = None;
        if let Some((player, progress)) = player {
            self.player = Some(player);
            self.flac_progress = progress;
        }
    }
}

struct Playback {
    id: u64,
    track_id: String,
    data: AudioData,
    offset: Duration,
    paused: bool,
    loaded: bool,
}

enum AudioData {
    Complete(Arc<[u8]>),
    Buffered(Arc<FlacBuffer>),
}

impl Playback {
    fn make_player(
        &self,
        mixer: &Mixer,
        dsp: &Arc<SharedDsp>,
        volume: f32,
        position: Duration,
    ) -> Result<(Player, Option<Arc<FlacProgress>>), StartError> {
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
            if !position.is_zero() {
                source.try_seek(position).map_err(StartError::Seek)?;
            }
            player.append(EqualizerSource::new(source, dsp.clone()));
            Ok((player, None))
        } else if let AudioData::Buffered(buffer) = &self.data {
            let (source, progress) =
                FlacSource::open(buffer.clone(), position).map_err(StartError::Buffer)?;
            player.append(EqualizerSource::new(source, dsp.clone()));
            Ok((player, Some(progress)))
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
    dsp: Arc<SharedDsp>,
    volume: f32,
    events: mpsc::Sender<PlayerEvent>,
    next_device_check: Instant,
    unavailable_reported: bool,
}

impl AudioLoop {
    fn new(dsp: Arc<SharedDsp>, volume: f32, events: mpsc::Sender<PlayerEvent>) -> Self {
        Self {
            output: None,
            playback: None,
            dsp,
            volume: volume.clamp(0.0, 2.0),
            events,
            next_device_check: Instant::now(),
            unavailable_reported: false,
        }
    }

    fn run(mut self, commands: std_mpsc::Receiver<AudioCommand>) {
        loop {
            self.check_output();
            let interval = if self.playback.as_ref().is_some_and(|track| !track.loaded) {
                40
            } else {
                250
            };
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
            if self
                .output
                .as_ref()
                .and_then(|output| output.player.as_ref())
                .is_some_and(Player::empty)
            {
                if let Some(track) = self.playback.take() {
                    let _ = self.events.blocking_send(PlayerEvent::TrackEnded {
                        playback_id: track.id,
                    });
                }
                if let Some(output) = self.output.as_mut() {
                    output.set_player(None);
                }
            } else if self.output.is_some() {
                self.send_position(false);
            }
        }
    }

    fn position(&self) -> Option<(u64, Duration)> {
        let track = self.playback.as_ref()?;
        let elapsed =
            self.output
                .as_ref()
                .map_or(Duration::ZERO, |output| match &output.flac_progress {
                    Some(progress) => progress.elapsed(),
                    None => output
                        .player
                        .as_ref()
                        .map_or(Duration::ZERO, Player::get_pos),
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
        if !failed && now < self.next_device_check {
            return;
        }
        self.next_device_check = now + Duration::from_secs(1);
        if failed {
            self.detach_output();
        }
        let device = cpal::default_host().default_output_device();
        let device_id = device.as_ref().and_then(|device| device.id().ok());
        if self
            .output
            .as_ref()
            .is_some_and(|output| device_id.is_none() || output.device_id == device_id)
        {
            return;
        }
        if let Some(device) = device {
            match AudioOutput::open(device, device_id) {
                Ok(output) => {
                    self.detach_output();
                    self.output = Some(output);
                    self.unavailable_reported = false;
                    self.attach_track();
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
        self.output = None;
    }

    fn attach_track(&mut self) {
        let (Some(track), Some(output)) = (self.playback.as_mut(), self.output.as_mut()) else {
            return;
        };
        let mut start =
            track.make_player(output.sink.mixer(), &self.dsp, self.volume, track.offset);
        if let Err(StartError::Seek(error)) = start {
            let _ = self.events.blocking_send(PlayerEvent::SeekFailed {
                playback_id: track.id,
                message: format!("не удалось восстановить позицию трека: {error}"),
            });
            track.offset = Duration::ZERO;
            start = track.make_player(output.sink.mixer(), &self.dsp, self.volume, track.offset);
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
    ) {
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
        });
        self.attach_track();
    }

    fn handle(&mut self, command: AudioCommand) -> bool {
        match command {
            AudioCommand::LoadAndPlay {
                playback_id,
                track_id,
                bytes,
                start_paused,
                start_position,
            } => self.load_track(
                playback_id,
                track_id,
                AudioData::Complete(bytes),
                start_paused,
                start_position,
            ),
            AudioCommand::LoadBufferedFlac {
                playback_id,
                track_id,
                buffer,
                start_paused,
                start_position,
            } => {
                self.load_track(
                    playback_id,
                    track_id,
                    AudioData::Buffered(buffer),
                    start_paused,
                    start_position,
                );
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
                self.send_position(true);
            }
            AudioCommand::Seek(position) => {
                let Some(track) = self.playback.as_mut() else {
                    return true;
                };
                if let Some(output) = self.output.as_mut() {
                    match track.make_player(output.sink.mixer(), &self.dsp, self.volume, position) {
                        Ok(player) => output.set_player(Some(player)),
                        Err(error) => {
                            let _ = self.events.blocking_send(PlayerEvent::SeekFailed {
                                playback_id: track.id,
                                message: format!("не удалось перемотать трек: {error}"),
                            });
                            return true;
                        }
                    }
                }
                track.offset = position;
                self.send_position(true);
            }
            AudioCommand::SnapshotPosition(reply) => {
                let _ = reply.send(self.position());
            }
            AudioCommand::SetVolume(volume) => {
                self.volume = volume.clamp(0.0, 2.0);
                if let Some(player) = self
                    .output
                    .as_ref()
                    .and_then(|output| output.player.as_ref())
                {
                    player.set_volume(self.volume);
                }
            }
            AudioCommand::Stop => {
                self.playback = None;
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
        let track = Playback {
            id: 1,
            track_id: "1".into(),
            data: AudioData::Complete(frame.repeat(160).into()),
            offset: start,
            paused: true,
            loaded: false,
        };
        let (mixer, _output) = rodio::mixer::mixer(
            rodio::ChannelCount::MIN,
            rodio::SampleRate::new(44_100).unwrap(),
        );
        let (player, _) = track.make_player(&mixer, &dsp, 0.3, start).unwrap();
        assert!(player.is_paused());
        assert_eq!(player.volume(), 0.3);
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
        let mut audio = AudioLoop::new(SharedDsp::new(EqualizerConfig::default()), 0.5, sender);
        audio.load_track(
            3,
            "track".into(),
            AudioData::Complete(Arc::from([])),
            false,
            Duration::from_secs(1),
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
}
