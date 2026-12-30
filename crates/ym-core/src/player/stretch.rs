//! Сохраняющее высоту тона (pitch-preserving) масштабирование времени WSOLA,
//! независимый сдвиг тона (Pitch Shift ±12 полутонов) и пропуск тишины (Skip Silence).

use std::collections::VecDeque;
use std::f32::consts::PI;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::time::Duration;

use rodio::source::SeekError;
use rodio::{ChannelCount, Sample, SampleRate, Source};

const MAX_CHANNELS: usize = 8;
const SILENCE_INTRO_THRESHOLD: f32 = 0.0015;
const SILENCE_GAP_THRESHOLD: f32 = 0.0012;

/// Потокобезопасная позиция воспроизведения в исходном аудиопотоке (с учётом скорости и тона).
pub(crate) struct StretchProgress {
    elapsed_frames: AtomicU64,
    rate: u32,
}

impl StretchProgress {
    pub fn elapsed(&self) -> Duration {
        let frames = self.elapsed_frames.load(Ordering::Relaxed);
        Duration::from_secs_f64(frames as f64 / f64::from(self.rate.max(1)))
    }
}

struct SharedSpeedInner {
    speed: AtomicU32,
    pitch: AtomicU32,
    skip_silence: AtomicBool,
}

/// Потокобезопасные целевые параметры скорости, высоты тона и пропуска тишины.
#[derive(Clone)]
pub(crate) struct SharedSpeed(Arc<SharedSpeedInner>);

impl SharedSpeed {
    pub fn new(speed: f32) -> Self {
        Self(Arc::new(SharedSpeedInner {
            speed: AtomicU32::new(crate::settings::normalize_playback_speed(speed).to_bits()),
            pitch: AtomicU32::new(0.0_f32.to_bits()),
            skip_silence: AtomicBool::new(false),
        }))
    }

    pub fn set(&self, speed: f32) {
        self.0.speed.store(
            crate::settings::normalize_playback_speed(speed).to_bits(),
            Ordering::Relaxed,
        );
    }

    pub fn get(&self) -> f32 {
        f32::from_bits(self.0.speed.load(Ordering::Relaxed)).clamp(0.5, 2.0)
    }

    pub fn set_pitch(&self, semitones: f32) {
        self.0.pitch.store(
            crate::settings::normalize_pitch_semitones(semitones).to_bits(),
            Ordering::Relaxed,
        );
    }

    pub fn pitch(&self) -> f32 {
        f32::from_bits(self.0.pitch.load(Ordering::Relaxed)).clamp(-12.0, 12.0)
    }

    pub fn pitch_ratio(&self) -> f32 {
        2.0_f32.powf(self.pitch() / 12.0)
    }

    pub fn wsola_rate(&self) -> f32 {
        (self.get() / self.pitch_ratio()).clamp(0.25, 4.0)
    }

    pub fn set_skip_silence(&self, enabled: bool) {
        self.0.skip_silence.store(enabled, Ordering::Relaxed);
    }

    pub fn skip_silence(&self) -> bool {
        self.0.skip_silence.load(Ordering::Relaxed)
    }
}

/// Внутренняя WSOLA-стадия + пропуск тишины, выдающая кадры с темпом `speed / pitch_ratio`.
struct WsolaStretchSource<S> {
    inner: S,
    speed_ctrl: SharedSpeed,
    progress: Arc<StretchProgress>,
    channels: usize,
    sample_rate: u32,
    half_w: usize,
    win_len: usize,
    max_seek: usize,
    cmp_len: usize,
    hann: Vec<f32>,

    buf: Vec<f32>,
    buf_base_frame: u64,
    eof: bool,

    in_pos: f64,
    natural_frame: u64,
    wsola_active: bool,
    prev_tail: Vec<f32>,

    out_fifo: Vec<f32>,
    out_cursor: usize,
    out_frame_cursor_base: f64,
    out_frame_cursor_step: f64,
    hop_frame_idx: usize,
    passthrough_sample_idx: usize,

    intro_sound_seen: bool,
    intro_skipped_frames: u64,
    silent_run_frames: u64,
    lead_ring: VecDeque<f32>,

    mono_ref: Vec<f32>,
    mono_buf: Vec<f32>,
}

impl<S: Source> WsolaStretchSource<S> {
    fn new(inner: S, speed_ctrl: SharedSpeed) -> (Self, Arc<StretchProgress>) {
        let channels = (inner.channels().get() as usize).clamp(1, MAX_CHANNELS);
        let sample_rate = inner.sample_rate().get().max(8000);
        let sr = sample_rate as usize;

        let half_w = (sr * 25 / 1000).max(256);
        let win_len = half_w * 2;
        let max_seek = (sr * 12 / 1000).max(128);
        let cmp_len = half_w.min(512);

        let hann: Vec<f32> = (0..win_len)
            .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / win_len as f32).cos()))
            .collect();

        let progress = Arc::new(StretchProgress {
            elapsed_frames: AtomicU64::new(0),
            rate: sample_rate,
        });

        let instance = Self {
            inner,
            speed_ctrl,
            progress: progress.clone(),
            channels,
            sample_rate,
            half_w,
            win_len,
            max_seek,
            cmp_len,
            hann,
            buf: Vec::with_capacity((win_len + max_seek * 3) * channels),
            buf_base_frame: 0,
            eof: false,
            in_pos: 0.0,
            natural_frame: 0,
            wsola_active: false,
            prev_tail: Vec::new(),
            out_fifo: Vec::with_capacity(half_w * channels),
            out_cursor: 0,
            out_frame_cursor_base: 0.0,
            out_frame_cursor_step: 1.0,
            hop_frame_idx: 0,
            passthrough_sample_idx: 0,
            intro_sound_seen: false,
            intro_skipped_frames: 0,
            silent_run_frames: 0,
            lead_ring: VecDeque::with_capacity((sr * 25 / 1000) * channels),
            mono_ref: Vec::with_capacity(cmp_len),
            mono_buf: Vec::new(),
        };
        (instance, progress)
    }

    #[inline]
    fn buf_frames(&self) -> usize {
        self.buf.len() / self.channels
    }

    fn pull_one_raw_frame(&mut self, out: &mut [f32]) -> bool {
        for slot in out.iter_mut().take(self.channels) {
            match self.inner.next() {
                Some(sample) => *slot = sample,
                None => {
                    self.eof = true;
                    return false;
                }
            }
        }
        true
    }

    fn pull_until_frames(&mut self, abs_frame_end: u64) {
        let mut frame_scratch = [0.0_f32; MAX_CHANNELS];
        let sr = u64::from(self.sample_rate);
        let lead_cap_frames = (self.sample_rate as usize * 20 / 1000).max(64);
        let max_intro_skip = sr * 12;
        let max_gap_frames = sr * 20;

        while !self.eof {
            let have_end = self.buf_base_frame + self.buf_frames() as u64;
            if have_end >= abs_frame_end {
                break;
            }
            if !self.pull_one_raw_frame(&mut frame_scratch) {
                break;
            }

            if !self.speed_ctrl.skip_silence() {
                self.intro_sound_seen = true;
                self.silent_run_frames = 0;
                self.lead_ring.clear();
                self.buf.extend_from_slice(&frame_scratch[..self.channels]);
                continue;
            }

            let mut peak = 0.0_f32;
            for &s in &frame_scratch[..self.channels] {
                peak = peak.max(s.abs());
            }

            if !self.intro_sound_seen {
                if peak < SILENCE_INTRO_THRESHOLD && self.intro_skipped_frames < max_intro_skip {
                    self.intro_skipped_frames += 1;
                    if self.lead_ring.len() / self.channels >= lead_cap_frames {
                        self.lead_ring.drain(..self.channels);
                    }
                    self.lead_ring.extend(&frame_scratch[..self.channels]);
                    self.buf_base_frame += 1;
                    self.natural_frame += 1;
                    self.in_pos += 1.0;
                    self.progress
                        .elapsed_frames
                        .fetch_max(self.buf_base_frame, Ordering::Relaxed);
                    continue;
                }
                self.intro_sound_seen = true;
                if !self.lead_ring.is_empty() {
                    let ring_frames = self.lead_ring.len() / self.channels;
                    self.buf_base_frame = self.buf_base_frame.saturating_sub(ring_frames as u64);
                    self.natural_frame = self.buf_base_frame;
                    self.in_pos = self.buf_base_frame as f64;
                    let mut idx = 0;
                    while let Some(val) = self.lead_ring.pop_front() {
                        let f = idx / self.channels;
                        let fade = (f as f32 / ring_frames.max(1) as f32).min(1.0);
                        self.buf.push(val * fade);
                        idx += 1;
                    }
                }
                self.buf.extend_from_slice(&frame_scratch[..self.channels]);
                continue;
            }

            if peak < SILENCE_GAP_THRESHOLD {
                self.silent_run_frames += 1;
                if self.silent_run_frames > sr && self.silent_run_frames <= max_gap_frames {
                    self.buf_base_frame += 1;
                    self.natural_frame += 1;
                    self.in_pos += 1.0;
                    self.progress
                        .elapsed_frames
                        .fetch_max(self.buf_base_frame, Ordering::Relaxed);
                    continue;
                }
            } else {
                self.silent_run_frames = 0;
            }

            self.buf.extend_from_slice(&frame_scratch[..self.channels]);
        }
    }

    fn trim_prefix(&mut self, keep_from_abs: u64) {
        if keep_from_abs <= self.buf_base_frame {
            return;
        }
        let drop_frames = (keep_from_abs - self.buf_base_frame) as usize;
        let available_frames = self.buf_frames();
        let actual_drop = drop_frames.min(available_frames);
        if actual_drop > 0 {
            self.buf.drain(..actual_drop * self.channels);
            self.buf_base_frame += actual_drop as u64;
        }
    }

    fn find_best_offset(
        &mut self,
        ref_rel: usize,
        search_min_rel: usize,
        search_max_rel: usize,
    ) -> usize {
        let total_frames = self.buf_frames();
        if total_frames < search_min_rel + self.cmp_len || total_frames < ref_rel + self.cmp_len {
            return search_min_rel.min(total_frames);
        }
        let ch = self.channels;
        let inv_ch = 1.0 / ch as f32;

        self.mono_ref.clear();
        let mut ref_energy = 0.0_f32;
        for f in 0..self.cmp_len {
            let base = (ref_rel + f) * ch;
            let mut sum = 0.0_f32;
            for c in 0..ch {
                sum += self.buf[base + c];
            }
            let m = sum * inv_ch;
            ref_energy += m * m;
            self.mono_ref.push(m);
        }

        let center = (search_min_rel + search_max_rel) / 2;
        if ref_energy <= 1e-8 {
            return center.min(total_frames.saturating_sub(self.win_len));
        }

        let max_valid_start = total_frames.saturating_sub(self.cmp_len);
        let lo = search_min_rel.min(max_valid_start);
        let hi = search_max_rel.min(max_valid_start);
        if lo >= hi {
            return lo;
        }

        self.mono_buf.clear();
        self.mono_buf.reserve(hi - lo + self.cmp_len);
        for f in lo..(hi + self.cmp_len) {
            let base = f * ch;
            let mut sum = 0.0_f32;
            for c in 0..ch {
                sum += self.buf[base + c];
            }
            self.mono_buf.push(sum * inv_ch);
        }

        let score_at = |cand_rel: usize| -> f32 {
            let offset = cand_rel - lo;
            let mut dot = 0.0_f32;
            let mut cand_e = 0.0_f32;
            for i in 0..self.cmp_len {
                let r = self.mono_ref[i];
                let x = self.mono_buf[offset + i];
                dot += r * x;
                cand_e += x * x;
            }
            if cand_e <= 1e-9 {
                return -1.0;
            }
            let dist_penalty = (cand_rel as f32 - center as f32).abs() * 1e-5;
            (dot / (cand_e * ref_energy).sqrt()) - dist_penalty
        };

        let mut best_pos = center.clamp(lo, hi);
        let mut best_score = score_at(best_pos);

        let mut cand = lo;
        while cand <= hi {
            let s = score_at(cand);
            if s > best_score {
                best_score = s;
                best_pos = cand;
            }
            cand += 4;
        }

        let fine_lo = best_pos.saturating_sub(4).max(lo);
        let fine_hi = (best_pos + 4).min(hi);
        for cand in fine_lo..=fine_hi {
            let s = score_at(cand);
            if s > best_score {
                best_score = s;
                best_pos = cand;
            }
        }
        best_pos
    }

    fn flush_remaining_tail(&mut self, tail_only: bool) {
        self.out_fifo.clear();
        self.out_cursor = 0;
        if self.prev_tail.is_empty() {
            self.wsola_active = false;
            return;
        }
        let ch = self.channels;
        if tail_only {
            self.out_fifo.extend_from_slice(&self.prev_tail);
        } else {
            let cur_abs = (self.in_pos.round().max(0.0) as u64).max(self.buf_base_frame);
            let cur_rel = (cur_abs - self.buf_base_frame) as usize;
            let avail = self.buf_frames().saturating_sub(cur_rel);
            let count = avail.min(self.half_w);
            for f in 0..count {
                let b = (cur_rel + f) * ch;
                let t = f * ch;
                for c in 0..ch {
                    self.out_fifo
                        .push(self.prev_tail[t + c] + self.hann[f] * self.buf[b + c]);
                }
            }
        }
        self.prev_tail.clear();
        self.buf.clear();
        self.eof = true;
        self.wsola_active = false;
    }

    fn synthesize_next_hop(&mut self, rate: f32) -> bool {
        let ch = self.channels;
        let half = self.half_w;
        let win = self.win_len;

        if (rate - 1.0).abs() < 0.005 {
            if !self.wsola_active {
                return false;
            }
            let nat_abs = self.natural_frame.max(self.buf_base_frame);
            self.pull_until_frames(nat_abs + half as u64);
            let nat_rel = (nat_abs - self.buf_base_frame) as usize;
            let avail = self.buf_frames().saturating_sub(nat_rel);
            if avail < half {
                self.flush_remaining_tail(avail == 0);
                return !self.out_fifo.is_empty();
            }
            self.out_fifo.clear();
            self.out_cursor = 0;
            for f in 0..half {
                let b = (nat_rel + f) * ch;
                let t = f * ch;
                for c in 0..ch {
                    self.out_fifo
                        .push(self.prev_tail[t + c] + self.hann[f] * self.buf[b + c]);
                }
            }
            self.prev_tail.clear();
            self.wsola_active = false;
            let resume_abs = nat_abs + half as u64;
            self.in_pos = resume_abs as f64;
            self.out_frame_cursor_base = nat_abs as f64;
            self.out_frame_cursor_step = 1.0;
            self.hop_frame_idx = 0;
            self.passthrough_sample_idx = 0;
            self.trim_prefix(resume_abs);
            return true;
        }

        if !self.wsola_active {
            let start_abs = (self.in_pos.round().max(0.0) as u64).max(self.buf_base_frame);
            self.pull_until_frames(start_abs + win as u64);
            let start_rel = (start_abs - self.buf_base_frame) as usize;
            if self.buf_frames().saturating_sub(start_rel) < win {
                return false;
            }
            self.out_fifo.clear();
            self.out_cursor = 0;
            self.prev_tail.clear();
            for f in 0..half {
                let b1 = (start_rel + f) * ch;
                let b2 = (start_rel + half + f) * ch;
                for c in 0..ch {
                    self.out_fifo.push(self.buf[b1 + c]);
                    self.prev_tail
                        .push(self.hann[half + f] * self.buf[b2 + c]);
                }
            }
            self.natural_frame = start_abs + half as u64;
            self.in_pos = start_abs as f64 + (half as f64) * f64::from(rate);
            self.out_frame_cursor_base = start_abs as f64;
            self.out_frame_cursor_step = 1.0;
            self.hop_frame_idx = 0;
            self.wsola_active = true;
            return true;
        }

        let target_abs = self.in_pos.round().max(0.0) as u64;
        let search_lo_abs = target_abs
            .saturating_sub(self.max_seek as u64)
            .max(self.buf_base_frame);
        let search_hi_abs = target_abs + self.max_seek as u64;
        let needed_end = search_hi_abs.max(self.natural_frame) + win as u64;
        self.pull_until_frames(needed_end);

        let min_avail_end = self.buf_base_frame + self.buf_frames() as u64;
        if target_abs + half as u64 >= min_avail_end && self.eof {
            self.flush_remaining_tail(true);
            return !self.out_fifo.is_empty();
        }

        let search_lo_rel = search_lo_abs.saturating_sub(self.buf_base_frame) as usize;
        let max_start_rel = self.buf_frames().saturating_sub(win);
        if max_start_rel <= search_lo_rel && self.eof {
            self.flush_remaining_tail(false);
            return !self.out_fifo.is_empty();
        }

        let search_hi_rel =
            (search_hi_abs.saturating_sub(self.buf_base_frame) as usize).min(max_start_rel);
        let ref_rel = (self.natural_frame.saturating_sub(self.buf_base_frame) as usize)
            .min(self.buf_frames().saturating_sub(self.cmp_len));

        let best_rel = if search_lo_rel <= search_hi_rel {
            self.find_best_offset(ref_rel, search_lo_rel, search_hi_rel)
        } else {
            max_start_rel
        };
        let best_abs = self.buf_base_frame + best_rel as u64;

        self.out_fifo.clear();
        self.out_cursor = 0;
        let mut next_tail = Vec::with_capacity(half * ch);
        for f in 0..half {
            let b1 = (best_rel + f) * ch;
            let b2 = (best_rel + half + f) * ch;
            let t = f * ch;
            for c in 0..ch {
                self.out_fifo
                    .push(self.prev_tail[t + c] + self.hann[f] * self.buf[b1 + c]);
                next_tail.push(self.hann[half + f] * self.buf[b2 + c]);
            }
        }
        self.prev_tail = next_tail;

        self.out_frame_cursor_base = self.in_pos;
        self.out_frame_cursor_step = f64::from(rate);
        self.hop_frame_idx = 0;

        self.natural_frame = best_abs + half as u64;
        self.in_pos += (half as f64) * f64::from(rate);

        let next_lo = (self.in_pos.floor() as u64).saturating_sub(self.max_seek as u64);
        let keep_from = self.natural_frame.min(next_lo);
        self.trim_prefix(keep_from);
        true
    }
}

impl<S: Source> Iterator for WsolaStretchSource<S> {
    type Item = Sample;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            if self.out_cursor < self.out_fifo.len() {
                let sample = self.out_fifo[self.out_cursor];
                self.out_cursor += 1;
                if self.out_cursor % self.channels == 0 {
                    let frame_pos = (self.out_frame_cursor_base
                        + (self.hop_frame_idx as f64) * self.out_frame_cursor_step)
                        .max(0.0) as u64;
                    self.hop_frame_idx += 1;
                    self.progress
                        .elapsed_frames
                        .fetch_max(frame_pos, Ordering::Relaxed);
                }
                return Some(sample);
            }

            let rate = self.speed_ctrl.wsola_rate();
            if self.wsola_active || (rate - 1.0).abs() >= 0.005 {
                if self.synthesize_next_hop(rate) {
                    continue;
                }
                if !self.buf.is_empty() && !self.wsola_active {
                    // Доигрываем остаток буфера.
                } else {
                    return None;
                }
            }

            if self.buf.is_empty() {
                self.pull_until_frames(self.buf_base_frame + 1);
                if self.buf.is_empty() {
                    return None;
                }
            }

            let sample = self.buf[self.passthrough_sample_idx];
            self.passthrough_sample_idx += 1;
            if self.passthrough_sample_idx % self.channels == 0 {
                self.buf.drain(..self.channels);
                self.passthrough_sample_idx = 0;
                self.buf_base_frame += 1;
                self.in_pos = self.buf_base_frame as f64;
                self.progress
                    .elapsed_frames
                    .store(self.buf_base_frame, Ordering::Relaxed);
            }
            return Some(sample);
        }
    }
}

impl<S: Source> WsolaStretchSource<S> {
    fn try_seek_internal(&mut self, pos: Duration) -> Result<(), SeekError> {
        self.inner.try_seek(pos)?;
        self.buf.clear();
        self.out_fifo.clear();
        self.out_cursor = 0;
        self.prev_tail.clear();
        self.wsola_active = false;
        self.eof = false;
        self.passthrough_sample_idx = 0;
        self.intro_sound_seen = true;
        self.silent_run_frames = 0;
        self.lead_ring.clear();
        let frames = (pos.as_secs_f64() * f64::from(self.sample_rate)).round() as u64;
        self.buf_base_frame = frames;
        self.natural_frame = frames;
        self.in_pos = frames as f64;
        self.progress.elapsed_frames.store(frames, Ordering::Relaxed);
        Ok(())
    }
}

/// Полная обёртка над `rodio::Source`: независимая скорость (`0.5x..2x`),
/// сдвиг тона (`-12..+12` полутонов) и пропуск цифровой тишины.
pub(crate) struct TimeStretchSource<S> {
    inner: WsolaStretchSource<S>,
    ctrl: SharedSpeed,
    channels: usize,
    ring: Vec<f32>,
    ring_eof: bool,
    cursor: f64,
    out_ch_idx: usize,
    out_frame: [f32; MAX_CHANNELS],
}

impl<S: Source> TimeStretchSource<S> {
    pub fn new(inner: S, speed_ctrl: SharedSpeed) -> (Self, Arc<StretchProgress>) {
        let channels = (inner.channels().get() as usize).clamp(1, MAX_CHANNELS);
        let (wsola, progress) = WsolaStretchSource::new(inner, speed_ctrl.clone());
        let instance = Self {
            inner: wsola,
            ctrl: speed_ctrl,
            channels,
            ring: Vec::with_capacity(channels * 16),
            ring_eof: false,
            cursor: 0.0,
            out_ch_idx: channels,
            out_frame: [0.0; MAX_CHANNELS],
        };
        (instance, progress)
    }

    fn pull_ring_frame(&mut self) -> bool {
        if self.ring_eof {
            return false;
        }
        for _ in 0..self.channels {
            match self.inner.next() {
                Some(s) => self.ring.push(s),
                None => {
                    self.ring_eof = true;
                    return false;
                }
            }
        }
        true
    }
}

impl<S: Source> Iterator for TimeStretchSource<S> {
    type Item = Sample;

    fn next(&mut self) -> Option<Self::Item> {
        let ch = self.channels;
        if self.out_ch_idx < ch {
            let s = self.out_frame[self.out_ch_idx];
            self.out_ch_idx += 1;
            return Some(s);
        }

        let ratio = f64::from(self.ctrl.pitch_ratio());
        if (ratio - 1.0).abs() < 0.002 && self.ring.is_empty() {
            return self.inner.next();
        }

        let i0 = self.cursor.floor() as usize;
        if i0 > 0 {
            let avail_frames = self.ring.len() / ch;
            let drop = i0.min(avail_frames);
            if drop > 0 {
                self.ring.drain(..drop * ch);
                self.cursor -= drop as f64;
            }
        }

        let need_frames = self.cursor.floor() as usize + 2;
        while (self.ring.len() / ch) < need_frames {
            if !self.pull_ring_frame() {
                break;
            }
        }

        let avail = self.ring.len() / ch;
        let idx0 = self.cursor.floor() as usize;
        if idx0 >= avail {
            return None;
        }
        let idx1 = (idx0 + 1).min(avail - 1);
        let frac = (self.cursor - idx0 as f64) as f32;
        let b0 = idx0 * ch;
        let b1 = idx1 * ch;
        for c in 0..ch {
            let s0 = self.ring[b0 + c];
            let s1 = self.ring[b1 + c];
            self.out_frame[c] = s0 + (s1 - s0) * frac;
        }
        self.cursor += ratio;
        self.out_ch_idx = 1;
        Some(self.out_frame[0])
    }
}

impl<S: Source> Source for TimeStretchSource<S> {
    fn current_span_len(&self) -> Option<usize> {
        self.inner.inner.current_span_len()
    }

    fn channels(&self) -> ChannelCount {
        self.inner.inner.channels()
    }

    fn sample_rate(&self) -> SampleRate {
        self.inner.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.inner.total_duration()
    }

    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        self.ring.clear();
        self.ring_eof = false;
        self.cursor = 0.0;
        self.out_ch_idx = self.channels;
        self.inner.try_seek_internal(pos)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::num::NonZero;

    struct SineSource {
        freq: f32,
        rate: u32,
        channels: u16,
        total_frames: usize,
        frame: usize,
        ch: usize,
        silent_prefix_frames: usize,
    }

    impl Iterator for SineSource {
        type Item = f32;

        fn next(&mut self) -> Option<Self::Item> {
            if self.frame >= self.total_frames {
                return None;
            }
            let val = if self.frame < self.silent_prefix_frames {
                0.0
            } else {
                let t = self.frame as f32 / self.rate as f32;
                (2.0 * PI * self.freq * t).sin() * 0.6
            };
            self.ch += 1;
            if self.ch >= usize::from(self.channels) {
                self.ch = 0;
                self.frame += 1;
            }
            Some(val)
        }
    }

    impl Source for SineSource {
        fn current_span_len(&self) -> Option<usize> {
            Some((self.total_frames - self.frame) * usize::from(self.channels) - self.ch)
        }

        fn channels(&self) -> ChannelCount {
            NonZero::new(self.channels).unwrap()
        }

        fn sample_rate(&self) -> SampleRate {
            NonZero::new(self.rate).unwrap()
        }

        fn total_duration(&self) -> Option<Duration> {
            Some(Duration::from_secs_f32(
                self.total_frames as f32 / self.rate as f32,
            ))
        }
    }

    fn estimate_freq_hz(samples: &[f32], channels: usize, sample_rate: u32) -> f32 {
        let skip = samples.len() / 6;
        let mut crossings = 0usize;
        let mut prev = samples[skip];
        let mut i = skip + channels;
        let end = samples.len() - skip;
        while i < end {
            let cur = samples[i];
            if prev <= 0.0 && cur > 0.0 {
                crossings += 1;
            }
            prev = cur;
            i += channels;
        }
        let frames_measured = (end - skip) / channels;
        (crossings as f32) * (sample_rate as f32) / (frames_measured as f32)
    }

    #[test]
    fn preserves_pitch_and_scales_duration_for_sine_wave() {
        let rate = 44_100u32;
        let freq = 440.0_f32;
        let total_frames = rate as usize * 2;

        for speed in [0.75_f32, 1.5_f32, 2.0_f32] {
            let src = SineSource {
                freq,
                rate,
                channels: 2,
                total_frames,
                frame: 0,
                ch: 0,
                silent_prefix_frames: 0,
            };
            let ctrl = SharedSpeed::new(speed);
            let (stretch, progress) = TimeStretchSource::new(src, ctrl);
            let samples: Vec<f32> = stretch.collect();

            let out_frames = samples.len() / 2;
            let expected_frames = (total_frames as f32 / speed) as usize;
            let ratio_err =
                ((out_frames as f32) - (expected_frames as f32)).abs() / (expected_frames as f32);
            assert!(
                ratio_err < 0.08,
                "speed={speed}: expected ~{expected_frames} frames, got {out_frames}"
            );

            let max_amp = samples.iter().fold(0.0_f32, |m, &s| m.max(s.abs()));
            assert!(
                (0.50..=0.75).contains(&max_amp),
                "speed={speed}: unexpected peak amplitude {max_amp}"
            );

            let measured_hz = estimate_freq_hz(&samples, 2, rate);
            assert!(
                (measured_hz - freq).abs() < 15.0,
                "speed={speed}: pitch drifted to {measured_hz} Hz instead of {freq} Hz"
            );
            assert!(progress.elapsed() >= Duration::from_millis(1800));
        }
    }

    #[test]
    fn pitch_shift_changes_frequency_without_changing_duration() {
        let rate = 44_100u32;
        let freq = 440.0_f32;
        let total_frames = rate as usize * 2;
        let src = SineSource {
            freq,
            rate,
            channels: 2,
            total_frames,
            frame: 0,
            ch: 0,
            silent_prefix_frames: 0,
        };
        let ctrl = SharedSpeed::new(1.0);
        ctrl.set_pitch(12.0); // +1 октава -> ~880 Гц
        let (stretch, _) = TimeStretchSource::new(src, ctrl);
        let samples: Vec<f32> = stretch.collect();
        let out_frames = samples.len() / 2;
        let dur_err = ((out_frames as f32) - (total_frames as f32)).abs() / (total_frames as f32);
        assert!(dur_err < 0.08, "duration drifted: {out_frames} vs {total_frames}");
        let measured_hz = estimate_freq_hz(&samples, 2, rate);
        assert!(
            (measured_hz - 880.0).abs() < 30.0,
            "expected ~880 Hz for +12st, got {measured_hz} Hz"
        );
    }

    #[test]
    fn skips_leading_silence_when_enabled() {
        let rate = 44_100u32;
        let src = SineSource {
            freq: 440.0,
            rate,
            channels: 2,
            total_frames: rate as usize * 2,
            frame: 0,
            ch: 0,
            silent_prefix_frames: rate as usize, // 1 секунда нулей
        };
        let ctrl = SharedSpeed::new(1.0);
        ctrl.set_skip_silence(true);
        let (stretch, _) = TimeStretchSource::new(src, ctrl);
        let samples: Vec<f32> = stretch.collect();
        let out_frames = samples.len() / 2;
        assert!(
            out_frames < rate as usize + rate as usize / 6,
            "expected leading silence skipped (~1s left), got {out_frames} frames"
        );
    }

    #[test]
    fn live_speed_switching_produces_no_amplitude_spikes() {
        let rate = 44_100u32;
        let src = SineSource {
            freq: 330.0,
            rate,
            channels: 2,
            total_frames: rate as usize * 2,
            frame: 0,
            ch: 0,
            silent_prefix_frames: 0,
        };
        let ctrl = SharedSpeed::new(1.0);
        let (mut stretch, _) = TimeStretchSource::new(src, ctrl.clone());
        let mut all = Vec::new();
        for chunk in 0..8 {
            if chunk == 2 {
                ctrl.set(1.5);
            } else if chunk == 4 {
                ctrl.set(0.75);
            } else if chunk == 6 {
                ctrl.set(1.0);
            }
            for _ in 0..(rate as usize / 2) {
                if let Some(s) = stretch.next() {
                    all.push(s);
                }
            }
        }
        all.extend(stretch);
        assert!(!all.is_empty());
        let max_amp = all.iter().fold(0.0_f32, |m, &s| m.max(s.abs()));
        assert!(max_amp < 0.85, "amplitude spike detected: {max_amp}");
    }
}
