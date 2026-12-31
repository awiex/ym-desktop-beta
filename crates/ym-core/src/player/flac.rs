use std::io::{self, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, TryRecvError};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use rodio::{ChannelCount, Decoder, SampleRate, Source};

const START_BYTES: usize = 512 * 1024;
const PCM_FRAMES: usize = 2048;
const MAX_INITIAL_RESERVE_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug)]
pub struct FlacBuffer {
    length: u64,
    data: Mutex<DownloadData>,
    changed: Condvar,
}

impl FlacBuffer {
    pub(crate) fn complete_bytes(&self) -> Option<Arc<[u8]>> {
        self.data.lock().unwrap_or_else(|e| e.into_inner()).complete.clone()
    }
}

#[derive(Debug, Default)]
struct DownloadData {
    pending: Vec<u8>,
    complete: Option<Arc<[u8]>>,
    closed: bool,
}

pub(crate) struct FlacDownload(Arc<FlacBuffer>);

impl FlacDownload {
    pub fn new(length: u64) -> Self {
        let initial_cap = usize::try_from(length.min(MAX_INITIAL_RESERVE_BYTES)).unwrap_or(0);
        Self(Arc::new(FlacBuffer {
            length,
            data: Mutex::new(DownloadData {
                pending: Vec::with_capacity(initial_cap),
                complete: None,
                closed: false,
            }),
            changed: Condvar::new(),
        }))
    }

    pub fn push(&self, bytes: &[u8]) -> Option<Arc<FlacBuffer>> {
        let mut data = self.0.data.lock().unwrap_or_else(|e| e.into_inner());
        let first = data.pending.len() < START_BYTES;
        data.pending.extend_from_slice(bytes);
        self.0.changed.notify_all();
        (first
            && data.pending.len() >= START_BYTES
            && self.0.length > data.pending.len() as u64
            && stream_format(&data.pending).is_some())
        .then(|| self.0.clone())
    }

    pub fn finish(self) -> Arc<[u8]> {
        let mut data = self.0.data.lock().unwrap_or_else(|e| e.into_inner());
        let bytes = Arc::from(std::mem::take(&mut data.pending));
        data.complete = Some(Arc::clone(&bytes));
        data.closed = true;
        self.0.changed.notify_all();
        bytes
    }
}

impl Drop for FlacDownload {
    fn drop(&mut self) {
        self.0.data.lock().unwrap_or_else(|e| e.into_inner()).closed = true;
        self.0.changed.notify_all();
    }
}

struct FlacReader {
    input: Arc<FlacBuffer>,
    state: Arc<FlacProgress>,
    offset: u64,
}

impl Read for FlacReader {
    fn read(&mut self, output: &mut [u8]) -> io::Result<usize> {
        let data = self.input.data.lock().unwrap_or_else(|e| e.into_inner());
        let data = self
            .input
            .changed
            .wait_while(data, |data| {
                self.offset >= data.pending.len() as u64
                    && !data.closed
                    && !output.is_empty()
                    && !self.state.canceled.load(Ordering::Acquire)
            })
            .unwrap_or_else(|e| e.into_inner());
        if self.state.canceled.load(Ordering::Acquire) {
            return Err(io::Error::other("FLAC decoder stopped"));
        }
        let bytes = data.complete.as_deref().unwrap_or(&data.pending);
        let start = usize::try_from(self.offset).unwrap_or(usize::MAX);
        let available = bytes.get(start..).unwrap_or_default();
        let count = available.len().min(output.len());
        output[..count].copy_from_slice(&available[..count]);
        self.offset += count as u64;
        Ok(count)
    }
}

impl Seek for FlacReader {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        self.offset = match from {
            SeekFrom::Start(position) => Some(position),
            SeekFrom::Current(delta) => self.offset.checked_add_signed(delta),
            SeekFrom::End(delta) => self.input.length.checked_add_signed(delta),
        }
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid FLAC seek"))?;
        Ok(self.offset)
    }
}

fn stream_format(bytes: &[u8]) -> Option<(ChannelCount, SampleRate, u64)> {
    // Native FLAC begins with a 34-byte STREAMINFO block. Its packed fields
    // include the sample rate, channel count and sample count per channel.
    if bytes.get(..8)? != b"fLaC\x00\x00\x00\x22" && bytes.get(..8)? != b"fLaC\x80\x00\x00\x22" {
        return None;
    }
    let packed = u64::from_be_bytes(bytes.get(18..26)?.try_into().ok()?);
    let channels = ChannelCount::new(((packed >> 41) as u16 & 7) + 1)?;
    let rate = SampleRate::new((packed >> 44) as u32)?;
    Some((channels, rate, packed & ((1 << 36) - 1)))
}

pub(crate) struct FlacProgress {
    played: AtomicU64,
    rate: SampleRate,
    channels: ChannelCount,
    ready: AtomicBool,
    failed: AtomicBool,
    canceled: AtomicBool,
}

impl FlacProgress {
    pub fn elapsed(&self) -> Duration {
        let frames = self.played.load(Ordering::Relaxed) / u64::from(self.channels.get());
        Duration::from_secs_f64(frames as f64 / f64::from(self.rate.get()))
    }

    pub fn ready(&self) -> bool {
        self.ready.load(Ordering::Acquire)
    }

    pub fn failed(&self) -> bool {
        self.failed.load(Ordering::Acquire)
    }
}

pub(crate) struct FlacSource {
    input: Arc<FlacBuffer>,
    progress: Arc<FlacProgress>,
    receiver: Receiver<Vec<f32>>,
    chunk: std::vec::IntoIter<f32>,
    silence_left: usize,
    duration: Option<Duration>,
}

impl FlacSource {
    pub fn open(
        input: Arc<FlacBuffer>,
        position: Duration,
    ) -> io::Result<(Self, Arc<FlacProgress>)> {
        let (channels, rate, frames) = {
            let data = input.data.lock().unwrap_or_else(|e| e.into_inner());
            stream_format(data.complete.as_deref().unwrap_or(&data.pending))
                .ok_or_else(|| io::Error::other("invalid FLAC stream header"))?
        };
        let duration =
            (frames != 0).then(|| Duration::from_secs_f64(frames as f64 / f64::from(rate.get())));
        let progress = Arc::new(FlacProgress {
            played: AtomicU64::new(0),
            rate,
            channels,
            ready: AtomicBool::new(false),
            failed: AtomicBool::new(false),
            canceled: AtomicBool::new(false),
        });
        let reader = FlacReader {
            input: input.clone(),
            state: progress.clone(),
            offset: 0,
        };
        let (sender, receiver) = mpsc::sync_channel(32);
        std::thread::Builder::new()
            .name("ym-flac-decoder".into())
            .spawn(move || {
                let input = reader.input.clone();
                let state = reader.state.clone();
                let result: Result<(), String> = (|| {
                    let mut decoder = Decoder::builder()
                        .with_data(reader)
                        .with_hint("flac")
                        .with_byte_len(input.length)
                        .build()
                        .map_err(|error| error.to_string())?;
                    if !position.is_zero() {
                        decoder
                            .try_seek(position)
                            .map_err(|error| error.to_string())?;
                    }
                    let mut decoded = 0;
                    loop {
                        let chunk: Vec<_> = decoder
                            .by_ref()
                            .take(PCM_FRAMES * usize::from(channels.get()))
                            .collect();
                        if chunk.is_empty() {
                            break;
                        }
                        decoded += chunk.len() as u64 / u64::from(channels.get());
                        if sender.send(chunk).is_err() {
                            return Ok(());
                        }
                        state.ready.store(true, Ordering::Release);
                    }
                    let start = (position.as_secs_f64() * f64::from(rate.get())) as u64;
                    if input.data.lock().unwrap_or_else(|e| e.into_inner()).complete.is_none()
                        || (frames != 0 && start + decoded + (PCM_FRAMES as u64) < frames)
                    {
                        return Err("неполный аудиопоток FLAC".into());
                    }
                    Ok(())
                })();
                if let Err(error) = result
                    && !state.canceled.load(Ordering::Acquire)
                {
                    tracing::debug!("не удалось начать FLAC с буфера: {error}");
                    state.failed.store(true, Ordering::Release);
                }
            })?;
        Ok((
            Self {
                input,
                progress: progress.clone(),
                receiver,
                chunk: Vec::new().into_iter(),
                silence_left: 0,
                duration,
            },
            progress,
        ))
    }
}

impl Iterator for FlacSource {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        if self.silence_left > 0 {
            self.silence_left -= 1;
            return Some(0.0);
        }
        if self.chunk.len() == 0 {
            match self.receiver.try_recv() {
                Ok(chunk) => self.chunk = chunk.into_iter(),
                Err(TryRecvError::Disconnected) if !self.progress.failed() => return None,
                Err(_) => {
                    // Insert only whole frames. Buffer underruns don't advance the track clock.
                    self.silence_left = 64 * usize::from(self.progress.channels.get()) - 1;
                    return Some(0.0);
                }
            }
        }
        self.progress.played.fetch_add(1, Ordering::Relaxed);
        self.chunk.next()
    }
}

impl Source for FlacSource {
    fn current_span_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> ChannelCount {
        self.progress.channels
    }
    fn sample_rate(&self) -> SampleRate {
        self.progress.rate
    }
    fn total_duration(&self) -> Option<Duration> {
        self.duration
    }
}

impl Drop for FlacSource {
    fn drop(&mut self) {
        self.progress.canceled.store(true, Ordering::Release);
        // Pair cancellation with the wait predicate so its notification can't be lost.
        let _data = self.input.data.lock().unwrap_or_else(|e| e.into_inner());
        self.input.changed.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn decodes_flac_before_finishing_download() {
        // Insert padding between STREAMINFO and the remaining FLAC metadata.
        let fixture = include_bytes!("../../tests/fixtures/silence.flac");
        let mut bytes = fixture[..42].to_vec();
        let pad_len = (START_BYTES as u32).to_be_bytes();
        bytes.extend_from_slice(&[1, pad_len[1], pad_len[2], pad_len[3]]);
        bytes.resize(bytes.len() + START_BYTES, 0);
        bytes.extend_from_slice(&fixture[42..]);

        let download = FlacDownload::new(bytes.len() as u64);
        let split = START_BYTES + 2_048;
        let started = Instant::now();
        let buffer = download
            .push(&bytes[..split])
            .expect("enough data for a FLAC buffer");
        let (mut output, progress) = FlacSource::open(buffer.clone(), Duration::ZERO).unwrap();
        let deadline = started + Duration::from_secs(2);
        while progress.elapsed().is_zero() && Instant::now() < deadline {
            assert!(!progress.failed());
            assert!(output.next().is_some());
            std::thread::sleep(Duration::from_micros(100));
        }
        assert!(progress.ready());
        assert!(progress.elapsed() > Duration::ZERO);
        assert!(buffer.complete_bytes().is_none());
        eprintln!(
            "FLAC first PCM available after {:?} with trailing bytes withheld",
            started.elapsed()
        );

        download.push(&bytes[split..]);
        assert_eq!(&*download.finish(), bytes);
    }
}
