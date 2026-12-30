use std::f32::consts::PI;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use rodio::source::SeekError;
use rodio::{ChannelCount, Sample, SampleRate, Source};
use serde::Serialize;

use crate::config::{EQ_BAND_FREQUENCIES, EqualizerConfig};

const MAX_CHANNELS: usize = 8;
const BAND_COUNT: usize = 10;
const EQ_Q: f32 = 1.41;
pub(crate) const SPECTRUM_FPS: u64 = 60;
const SPECTRUM_BANDS: usize = 3;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct WaveSpectrum {
    pub bass: f32,
    pub mid: f32,
    pub treble: f32,
}

/// Потокобезопасное состояние DSP, обновляемое из UI без прерывания воспроизведения.
pub struct SharedDsp {
    inner: RwLock<DspState>,
    spectrum_epoch: AtomicU32,
    spectrum_rms: [AtomicU32; SPECTRUM_BANDS],
}

struct DspState {
    generation: u64,
    config: EqualizerConfig,
}

impl SharedDsp {
    pub fn new(config: EqualizerConfig) -> Arc<Self> {
        Arc::new(Self {
            inner: RwLock::new(DspState {
                generation: 1,
                config,
            }),
            spectrum_epoch: AtomicU32::new(0),
            spectrum_rms: [const { AtomicU32::new(0) }; SPECTRUM_BANDS],
        })
    }

    pub fn update(&self, config: EqualizerConfig) {
        if let Ok(mut guard) = self.inner.write() {
            guard.config = config;
            guard.generation = guard.generation.wrapping_add(1);
        }
    }

    pub(crate) fn set_spectrum_enabled(&self, enabled: bool) {
        // The low bit enables analysis. The epoch also resets filter history on resume.
        self.clear_spectrum();
        let epoch = self.spectrum_epoch.load(Ordering::Relaxed);
        self.spectrum_epoch.store(
            (epoch.wrapping_add(2) & !1) | u32::from(enabled),
            Ordering::Release,
        );
    }

    fn clear_spectrum(&self) {
        for level in &self.spectrum_rms {
            level.store(0, Ordering::Relaxed);
        }
    }

    pub(crate) fn wave_spectrum(&self) -> WaveSpectrum {
        let [bass, mid, treble] = self
            .spectrum_rms
            .each_ref()
            .map(|value| f32::from_bits(value.load(Ordering::Relaxed)));
        WaveSpectrum { bass, mid, treble }
    }

    fn snapshot_if_changed(&self, local_gen: u64) -> Option<(u64, EqualizerConfig)> {
        let guard = self.inner.read().ok()?;
        if guard.generation != local_gen {
            Some((guard.generation, guard.config.clone()))
        } else {
            None
        }
    }
}

#[derive(Clone, Copy, Default)]
struct BiquadCoeffs {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
}

impl BiquadCoeffs {
    const fn bypass() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
        }
    }

    fn band_pass(low: f32, high: f32, sample_rate: f32) -> Self {
        let center = (low * high).sqrt();
        let q = center / (high - low);
        let omega = 2.0 * PI * center / sample_rate;
        let alpha = omega.sin() / (2.0 * q);
        let a0 = 1.0 + alpha;
        Self {
            b0: alpha / a0,
            b1: 0.0,
            b2: -alpha / a0,
            a1: -2.0 * omega.cos() / a0,
            a2: (1.0 - alpha) / a0,
        }
    }

    fn high_pass(freq: f32, sample_rate: f32) -> Self {
        if freq >= sample_rate * 0.5 {
            return Self::default();
        }
        let omega = 2.0 * PI * freq / sample_rate;
        let a0 = 1.0 + omega.sin() * std::f32::consts::FRAC_1_SQRT_2;
        let b0 = (1.0 + omega.cos()) / (2.0 * a0);
        Self {
            b0,
            b1: -2.0 * b0,
            b2: b0,
            a1: -2.0 * omega.cos() / a0,
            a2: 2.0 / a0 - 1.0,
        }
    }

    /// Коэффициенты peaking EQ по Audio EQ Cookbook.
    fn peaking(freq_hz: f32, sample_rate_hz: f32, gain_db: f32, q: f32) -> Self {
        if gain_db.abs() < 0.05 || freq_hz >= sample_rate_hz * 0.45 {
            return Self::bypass();
        }

        let a = 10.0_f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq_hz / sample_rate_hz;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos_w0;
        let b2 = 1.0 - alpha * a;
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha / a;

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct BiquadState {
    z1: f32,
    z2: f32,
}

impl BiquadState {
    #[inline]
    fn process(&mut self, x: f32, c: &BiquadCoeffs) -> f32 {
        let y = c.b0 * x + self.z1;
        self.z1 = c.b1 * x - c.a1 * y + self.z2;
        self.z2 = c.b2 * x - c.a2 * y;
        y
    }

    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
}

struct SpectrumAnalysis {
    filters: [BiquadCoeffs; SPECTRUM_BANDS],
    channels: [[BiquadState; MAX_CHANNELS]; SPECTRUM_BANDS],
    window_samples: usize,
    count: usize,
    sum_squares: [f32; SPECTRUM_BANDS],
    bass_peak: f32,
    epoch: u32,
}

impl SpectrumAnalysis {
    fn new(sample_rate: f32, channel_count: usize) -> Self {
        let window_frames = (sample_rate / SPECTRUM_FPS as f32).round().max(1.0) as usize;
        Self {
            filters: [
                BiquadCoeffs::band_pass(20.0, 120.0, sample_rate),
                BiquadCoeffs::band_pass(300.0, 2500.0, sample_rate),
                BiquadCoeffs::high_pass(4000.0, sample_rate),
            ],
            channels: [[BiquadState::default(); MAX_CHANNELS]; SPECTRUM_BANDS],
            window_samples: window_frames * channel_count,
            count: 0,
            sum_squares: [0.0; SPECTRUM_BANDS],
            bass_peak: 0.0,
            epoch: 0,
        }
    }

    fn reset(&mut self) {
        self.channels.fill([BiquadState::default(); MAX_CHANNELS]);
        self.count = 0;
        self.sum_squares.fill(0.0);
        self.bass_peak = 0.0;
    }

    fn process(&mut self, shared: &SharedDsp, sample: f32, channel: usize) {
        let epoch = shared.spectrum_epoch.load(Ordering::Acquire);
        if epoch & 1 == 0 {
            return;
        }
        if self.epoch != epoch {
            self.reset();
            self.epoch = epoch;
        }

        for (band, filter) in self.filters.iter().enumerate() {
            let filtered = self.channels[band][channel].process(sample, filter);
            self.sum_squares[band] += filtered * filtered;
            if band == 0 {
                self.bass_peak = self.bass_peak.max(filtered.abs());
            }
        }
        self.count += 1;
        if self.count == self.window_samples {
            if shared.spectrum_epoch.load(Ordering::Relaxed) == epoch {
                for (band, (sum, level)) in self
                    .sum_squares
                    .iter()
                    .zip(&shared.spectrum_rms)
                    .enumerate()
                {
                    let rms = (sum / self.count as f32).sqrt();
                    let metric = if band == 0 {
                        // Blend RMS with transient peak in 20-120 Hz so kick hits lock crisply to the beat.
                        rms * 0.60 + (self.bass_peak * std::f32::consts::FRAC_1_SQRT_2) * 0.40
                    } else {
                        rms
                    };
                    level.store(metric.to_bits(), Ordering::Relaxed);
                }
            }
            self.count = 0;
            self.sum_squares.fill(0.0);
            self.bass_peak = 0.0;
        }
    }
}

/// Обёртка над `rodio::Source`, применяющая Pre-amp `-6 dB`, 10-полосный EQ,
/// нормализацию громкости и пост-лимитер (`threshold: -2 dB, knee: 6, ratio: 12, attack: 3 ms, release: 150 ms`).
pub struct EqualizerSource<S> {
    inner: S,
    dsp: Arc<SharedDsp>,
    generation: u64,
    config: EqualizerConfig,
    coeffs: [BiquadCoeffs; BAND_COUNT],
    states: [[BiquadState; MAX_CHANNELS]; BAND_COUNT],
    channel_idx: usize,
    channels_count: usize,
    sample_rate_hz: f32,
    samples_until_poll: usize,
    has_eq_boost: bool,
    preamp_gain: f32,
    output_trim: f32,
    target_output_trim: f32,
    rms_sq: f32,
    norm_gain: f32,
    comp_env: f32,
    comp_attack_alpha: f32,
    comp_release_alpha: f32,
    crossfeed_lp_l: f32,
    crossfeed_lp_r: f32,
    crossfeed_alpha: f32,
    pending_sample: Option<f32>,
    spectrum: SpectrumAnalysis,
}

impl<S: Source> EqualizerSource<S> {
    pub fn new(inner: S, dsp: Arc<SharedDsp>) -> Self {
        let channels_count = (inner.channels().get() as usize).clamp(1, MAX_CHANNELS);
        let sample_rate_hz = inner.sample_rate().get() as f32;
        let interleaved_rate = (sample_rate_hz * channels_count as f32).max(8000.0);
        let crossfeed_alpha = 1.0 - (-2.0 * PI * 700.0 / sample_rate_hz.max(8000.0)).exp();

        let mut instance = Self {
            inner,
            dsp,
            generation: 0,
            config: EqualizerConfig::default(),
            coeffs: [BiquadCoeffs::bypass(); BAND_COUNT],
            states: [[BiquadState::default(); MAX_CHANNELS]; BAND_COUNT],
            channel_idx: 0,
            channels_count,
            sample_rate_hz,
            samples_until_poll: 0,
            has_eq_boost: false,
            preamp_gain: 1.0,
            output_trim: 1.0,
            target_output_trim: 1.0,
            rms_sq: 0.032,
            norm_gain: 1.0,
            comp_env: 0.0,
            comp_attack_alpha: 1.0 - (-1.0 / (0.003 * interleaved_rate)).exp(),
            comp_release_alpha: 1.0 - (-1.0 / (0.150 * interleaved_rate)).exp(),
            crossfeed_lp_l: 0.0,
            crossfeed_lp_r: 0.0,
            crossfeed_alpha,
            pending_sample: None,
            spectrum: SpectrumAnalysis::new(sample_rate_hz, channels_count),
        };
        instance.sync_dsp();
        instance
    }

    fn sync_dsp(&mut self) {
        if let Some((next_gen, cfg)) = self.dsp.snapshot_if_changed(self.generation) {
            self.generation = next_gen;
            self.config = cfg;
            self.recompute_coeffs();
        }
    }

    fn recompute_coeffs(&mut self) {
        self.target_output_trim = 10.0_f32.powf(self.config.preamp_db.clamp(-12.0, 12.0) / 20.0);
        self.has_eq_boost = self.config.enabled && self.config.bands_db.iter().any(|&db| db > 0.05);
        for (i, freq) in EQ_BAND_FREQUENCIES.iter().enumerate() {
            let gain = if self.config.enabled {
                self.config.bands_db[i].clamp(-12.0, 12.0)
            } else {
                0.0
            };
            self.coeffs[i] = BiquadCoeffs::peaking(*freq, self.sample_rate_hz, gain, EQ_Q);
        }
    }

    fn reset_filters(&mut self) {
        for band in &mut self.states {
            for ch in band.iter_mut() {
                ch.reset();
            }
        }
        self.channel_idx = 0;
        self.comp_env = 0.0;
        self.crossfeed_lp_l = 0.0;
        self.crossfeed_lp_r = 0.0;
        self.pending_sample = None;
    }

    #[inline]
    fn finish_sample(&mut self, mut sample: f32, ch: usize) -> f32 {
        if self.config.normalize_volume {
            self.rms_sq = self.rms_sq * 0.9996 + sample * sample * 0.0004;
            let rms = self.rms_sq.sqrt().max(0.01);
            let target_gain = (0.16 / rms).clamp(0.35, 1.8);
            self.norm_gain = self.norm_gain * 0.9992 + target_gain * 0.0008;
            sample *= self.norm_gain;
        }

        self.output_trim += (self.target_output_trim - self.output_trim) * 0.005;
        let output = self.apply_limiter(sample * self.output_trim);
        let meter_sample = if self.config.enabled {
            output / self.preamp_gain.max(0.5)
        } else {
            output
        };
        self.spectrum.process(&self.dsp, meter_sample, ch);
        output
    }

    /// Мягкий пост-компрессор / лимитер (threshold: -2 dBFS, knee: 6 dB, ratio: 12:1),
    /// исключающий цифровой клиппинг при подъёме частот эквалайзера.
    #[inline]
    fn apply_limiter(&mut self, sample: f32) -> f32 {
        let abs_x = sample.abs();
        let alpha = if abs_x > self.comp_env {
            self.comp_attack_alpha
        } else {
            self.comp_release_alpha
        };
        self.comp_env += alpha * (abs_x - self.comp_env);

        const THRESHOLD_DB: f32 = -2.0;
        const KNEE_DB: f32 = 6.0;
        const RATIO: f32 = 12.0;
        // Начало мягкого колена: T - W / 2 = -5 dBFS (~0.5623 линейно).
        if self.comp_env <= 0.56234 {
            return sample.clamp(-0.995, 0.995);
        }

        let in_db = 20.0 * self.comp_env.log10();
        let over = in_db - THRESHOLD_DB;
        let out_db = if 2.0 * over <= KNEE_DB {
            let x = over + KNEE_DB * 0.5;
            in_db + (1.0 / RATIO - 1.0) * (x * x) / (2.0 * KNEE_DB)
        } else {
            THRESHOLD_DB + over / RATIO
        };

        let gain = 10.0_f32.powf((out_db - in_db) / 20.0);
        (sample * gain).clamp(-0.995, 0.995)
    }
}

impl<S: Source> Iterator for EqualizerSource<S> {
    type Item = Sample;

    #[inline]
    fn next(&mut self) -> Option<Self::Item> {
        if let Some(pending) = self.pending_sample.take() {
            return Some(pending);
        }

        if self.samples_until_poll == 0 {
            self.sync_dsp();
            self.samples_until_poll = 512;
        } else {
            self.samples_until_poll -= 1;
        }

        // Стерео-кадр целиком для точного Crossfeed, ширины сцены и баланса L/R.
        if self.channels_count == 2 {
            let mut left = self.inner.next()?;
            let right_opt = self.inner.next();
            let mut right = right_opt.unwrap_or(0.0);

            // Pre-amp -6 dB (0.5x) перед фильтрами EQ при наличии подъёма полос.
            let target_preamp = if self.has_eq_boost { 0.5 } else { 1.0 };
            self.preamp_gain = self.preamp_gain * 0.995 + target_preamp * 0.005;

            if self.config.enabled {
                left *= self.preamp_gain;
                right *= self.preamp_gain;
                for band in 0..BAND_COUNT {
                    left = self.states[band][0].process(left, &self.coeffs[band]);
                    right = self.states[band][1].process(right, &self.coeffs[band]);
                }
            }

            if self.config.crossfeed_enabled {
                self.crossfeed_lp_l += self.crossfeed_alpha * (left - self.crossfeed_lp_l);
                self.crossfeed_lp_r += self.crossfeed_alpha * (right - self.crossfeed_lp_r);
                let next_l = left * 0.84 + self.crossfeed_lp_r * 0.28;
                let next_r = right * 0.84 + self.crossfeed_lp_l * 0.28;
                left = next_l;
                right = next_r;
            }

            let width = if self.config.stereo_width.is_finite() {
                self.config.stereo_width.clamp(0.0, 2.0)
            } else {
                1.0
            };
            if (width - 1.0).abs() > 0.01 {
                let mid = 0.5 * (left + right);
                let side = 0.5 * (left - right) * width;
                left = mid + side;
                right = mid - side;
            }

            let bal = if self.config.balance.is_finite() {
                self.config.balance.clamp(-1.0, 1.0)
            } else {
                0.0
            };
            if bal.abs() > 0.01 {
                let gain_l = if bal > 0.0 { 1.0 - bal } else { 1.0 };
                let gain_r = if bal < 0.0 { 1.0 + bal } else { 1.0 };
                left *= gain_l;
                right *= gain_r;
            }

            let out_l = self.finish_sample(left, 0);
            if right_opt.is_some() {
                let out_r = self.finish_sample(right, 1);
                self.pending_sample = Some(out_r);
            }
            return Some(out_l);
        }

        let mut sample = self.inner.next()?;
        let ch = self.channel_idx;
        self.channel_idx = (ch + 1) % self.channels_count;

        // Pre-amp -6 dB (0.5x) перед фильтрами EQ при наличии подъёма полос.
        let target_preamp = if self.has_eq_boost { 0.5 } else { 1.0 };
        self.preamp_gain = self.preamp_gain * 0.995 + target_preamp * 0.005;

        if self.config.enabled {
            sample *= self.preamp_gain;
            for band in 0..BAND_COUNT {
                sample = self.states[band][ch].process(sample, &self.coeffs[band]);
            }
        }

        Some(self.finish_sample(sample, ch))
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        self.inner.size_hint()
    }
}

impl<S: Source> Source for EqualizerSource<S> {
    fn current_span_len(&self) -> Option<usize> {
        self.inner.current_span_len()
    }

    fn channels(&self) -> ChannelCount {
        self.inner.channels()
    }

    fn sample_rate(&self) -> SampleRate {
        self.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }

    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        let res = self.inner.try_seek(pos);
        if res.is_ok() {
            self.reset_filters();
            self.spectrum.reset();
            self.dsp.clear_spectrum();
        }
        res
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::source::SineWave;

    #[test]
    fn spectrum_meter_separates_three_bands_and_stops_when_disabled() {
        const RATE: f32 = 48_000.0;
        fn tone_rms(dsp: &SharedDsp, frequency: f32) -> WaveSpectrum {
            let mut analyzer = SpectrumAnalysis::new(RATE, 1);
            for index in 0..(RATE as usize / 5) {
                let sample = (2.0 * PI * frequency * index as f32 / RATE).sin() * 0.5;
                analyzer.process(dsp, sample, 0);
            }
            dsp.wave_spectrum()
        }
        let dsp = SharedDsp::new(EqualizerConfig::default());
        assert_eq!(tone_rms(&dsp, 80.0).bass, 0.0);
        dsp.set_spectrum_enabled(true);
        let bass = tone_rms(&dsp, 80.0);
        let mid = tone_rms(&dsp, 900.0);
        let treble = tone_rms(&dsp, 8000.0);
        assert!(bass.bass > 0.30 && bass.mid < bass.bass * 0.35);
        assert!(mid.mid > 0.30 && mid.bass < mid.mid * 0.15);
        assert!(treble.treble > 0.30 && treble.mid < treble.treble * 0.3);
        dsp.set_spectrum_enabled(false);
        let off = tone_rms(&dsp, 8000.0);
        assert_eq!([off.bass, off.mid, off.treble], [0.0; 3]);
    }

    #[test]
    fn manual_output_trim_preserves_headroom_even_with_eq_disabled() {
        fn rms(preamp_db: f32) -> f32 {
            let cfg = EqualizerConfig {
                enabled: false,
                preamp_db,
                ..EqualizerConfig::default()
            };
            let source = SineWave::new(440.0).amplify(0.25);
            let samples: Vec<f32> = EqualizerSource::new(source, SharedDsp::new(cfg))
                .skip(3400)
                .take(1000)
                .collect();
            (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32)
                .sqrt()
        }
        assert!((rms(-6.0) / rms(0.0) - 0.501).abs() < 0.01);
    }

    #[test]
    fn eq_and_normalization_process_samples_without_nan() {
        let cfg = EqualizerConfig {
            enabled: true,
            normalize_volume: true,
            bands_db: [6.0, 4.0, 2.0, 0.0, -2.0, -2.0, 0.0, 3.0, 4.0, 5.0],
            ..Default::default()
        };
        let dsp = SharedDsp::new(cfg);

        let sine = SineWave::new(440.0).take_duration(Duration::from_millis(50));
        let mut eq = EqualizerSource::new(sine, dsp);

        let samples: Vec<f32> = eq.by_ref().take(1024).collect();
        assert_eq!(samples.len(), 1024);
        assert!(samples.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    }

    #[test]
    fn hall_preset_preamp_and_limiter_prevent_clipping() {
        let cfg = EqualizerConfig {
            enabled: true,
            normalize_volume: false,
            bands_db: [4.5, 3.5, 2.0, 0.0, -1.5, -1.5, 0.0, 2.5, 4.0, 4.5],
            ..Default::default()
        };
        let dsp = SharedDsp::new(cfg);

        // Полная амплитуда 60 Гц (пик ~0.95) проверяет Pre-amp -6 dB и лимитер.
        let bass = SineWave::new(60.0)
            .amplify(0.95)
            .take_duration(Duration::from_millis(80));
        let mut eq = EqualizerSource::new(bass, dsp);

        let samples: Vec<f32> = eq.by_ref().collect();
        assert!(!samples.is_empty());
        assert!(samples.iter().all(|s| s.is_finite() && s.abs() <= 0.995));
    }

    #[test]
    fn balance_and_stereo_width_process_stereo_frames_accurately() {
        struct StereoTestSource {
            rem: usize,
            idx: usize,
        }
        impl Iterator for StereoTestSource {
            type Item = f32;
            fn next(&mut self) -> Option<f32> {
                if self.rem == 0 {
                    return None;
                }
                self.rem -= 1;
                let cur = self.idx;
                self.idx += 1;
                Some(if cur % 2 == 0 { 0.4 } else { -0.2 })
            }
        }
        impl Source for StereoTestSource {
            fn current_span_len(&self) -> Option<usize> {
                Some(self.rem)
            }
            fn channels(&self) -> ChannelCount {
                std::num::NonZero::new(2).unwrap()
            }
            fn sample_rate(&self) -> SampleRate {
                std::num::NonZero::new(48_000).unwrap()
            }
            fn total_duration(&self) -> Option<Duration> {
                None
            }
        }

        let mono_cfg = EqualizerConfig {
            enabled: false,
            stereo_width: 0.0,
            ..Default::default()
        };
        let mono_out: Vec<f32> =
            EqualizerSource::new(StereoTestSource { rem: 20, idx: 0 }, SharedDsp::new(mono_cfg))
                .collect();
        assert_eq!(mono_out.len(), 20);
        for pair in mono_out.chunks_exact(2) {
            assert!((pair[0] - pair[1]).abs() < 1e-4, "width=0 must collapse L/R");
            assert!((pair[0] - 0.1).abs() < 1e-3);
        }

        let right_only_cfg = EqualizerConfig {
            enabled: false,
            balance: 1.0,
            ..Default::default()
        };
        let bal_out: Vec<f32> = EqualizerSource::new(
            StereoTestSource { rem: 20, idx: 0 },
            SharedDsp::new(right_only_cfg),
        )
        .collect();
        for pair in bal_out.chunks_exact(2) {
            assert!(pair[0].abs() < 1e-5, "balance=+1 must mute left channel");
            assert!((pair[1] + 0.2).abs() < 1e-3);
        }
    }
}
