/* Organic multi-layer plasma + volumetric harmonic liquid membrane renderer for the Wave view.
 * Reacts to real-time 20-120 Hz bass/mid/treble spectrum (Rust DSP stream or Web Audio API AnalyserNode)
 * with an automatic smooth sine-wave fallback. */

const WAVE_AUDIO_SOURCES = new WeakMap();
const PALETTE_TRANSITION_SEC = 1.2;

const WAVE_PLASMA_BLOBS = [
  {
    ax: 0.42, bx: 0.14, wx1: 0.43, wx2: 0.71, px: 0.2,
    ay: 0.34, by: 0.12, wy1: 0.53, wy2: 0.29, py: 1.1,
    radius: 0.62, stretch: 1.54, rotBase: 0.35, rotRate: 0.42, rotWave: 0.37,
    sizeWave: 0.61, alpha: 0.68, colorA: 0, colorB: 3, mix: 0.22,
  },
  {
    ax: 0.46, bx: 0.15, wx1: 0.37, wx2: 0.63, px: 2.3,
    ay: 0.38, by: 0.14, wy1: 0.47, wy2: 0.83, py: 0.4,
    radius: 0.58, stretch: 1.66, rotBase: 1.42, rotRate: -0.36, rotWave: 0.49,
    sizeWave: 0.53, alpha: 0.66, colorA: 1, colorB: 0, mix: 0.18,
  },
  {
    ax: 0.40, bx: 0.17, wx1: 0.51, wx2: 0.31, px: 4.1,
    ay: 0.42, by: 0.11, wy1: 0.39, wy2: 0.73, py: 2.7,
    radius: 0.60, stretch: 1.46, rotBase: 2.65, rotRate: 0.31, rotWave: 0.41,
    sizeWave: 0.67, alpha: 0.64, colorA: 2, colorB: 1, mix: 0.25,
  },
  {
    ax: 0.48, bx: 0.14, wx1: 0.29, wx2: 0.59, px: 5.2,
    ay: 0.35, by: 0.15, wy1: 0.61, wy2: 0.41, py: 3.9,
    radius: 0.52, stretch: 1.80, rotBase: -0.95, rotRate: -0.48, rotWave: 0.55,
    sizeWave: 0.71, alpha: 0.58, colorA: 3, colorB: 1, mix: 0.42,
  },
  {
    ax: 0.36, bx: 0.16, wx1: 0.57, wx2: 0.37, px: 1.6,
    ay: 0.44, by: 0.13, wy1: 0.43, wy2: 0.79, py: 5.1,
    radius: 0.54, stretch: 1.70, rotBase: 0.88, rotRate: 0.52, rotWave: 0.33,
    sizeWave: 0.47, alpha: 0.60, colorA: 0, colorB: 2, mix: 0.35,
  },
  {
    ax: 0.28, bx: 0.12, wx1: 0.67, wx2: 0.41, px: 3.4,
    ay: 0.27, by: 0.11, wy1: 0.59, wy2: 0.31, py: 1.8,
    radius: 0.45, stretch: 1.40, rotBase: 2.10, rotRate: -0.58, rotWave: 0.63,
    sizeWave: 0.79, alpha: 0.64, colorA: 3, colorB: 0, mix: 0.30,
  },
];

// Translucent volumetric "liquid" membranes rendered over the soft nebula glow.
const WAVE_LIQUID_MEMBRANES = [
  {
    radius: 0.72,
    driftAx: 0.06, driftAy: 0.05, driftWx: 0.47, driftWy: 0.53, driftPhase: 0.3,
    colorIdx: 0, rimIdx: 3, fillAlpha: 0.15, rimAlpha: 0.42, rimWidth: 0.0085,
    rotRate: 0.24,
    harmonics: [
      { n: 2, amp: 0.135, speed: 0.74, phase: 0.4, fn: "sin" },
      { n: 3, amp: 0.088, speed: -0.59, phase: 1.7, fn: "cos" },
      { n: 4, amp: 0.048, speed: 1.02, phase: 2.9, fn: "sin" },
      { n: 5, amp: 0.024, speed: -0.88, phase: 0.8, fn: "cos" },
    ],
  },
  {
    radius: 0.58,
    driftAx: 0.075, driftAy: 0.06, driftWx: 0.59, driftWy: 0.41, driftPhase: 2.2,
    colorIdx: 1, rimIdx: 0, fillAlpha: 0.16, rimAlpha: 0.46, rimWidth: 0.0078,
    rotRate: -0.31,
    harmonics: [
      { n: 2, amp: 0.155, speed: -0.82, phase: 2.1, fn: "cos" },
      { n: 3, amp: 0.102, speed: 0.67, phase: 0.5, fn: "sin" },
      { n: 5, amp: 0.044, speed: -1.08, phase: 3.4, fn: "sin" },
      { n: 4, amp: 0.030, speed: 0.94, phase: 1.3, fn: "cos" },
    ],
  },
  {
    radius: 0.44,
    driftAx: 0.048, driftAy: 0.052, driftWx: 0.67, driftWy: 0.71, driftPhase: 4.1,
    colorIdx: 2, rimIdx: 3, fillAlpha: 0.18, rimAlpha: 0.48, rimWidth: 0.0072,
    rotRate: 0.39,
    harmonics: [
      { n: 2, amp: 0.125, speed: 0.92, phase: 3.8, fn: "sin" },
      { n: 3, amp: 0.084, speed: -0.75, phase: 2.4, fn: "cos" },
      { n: 4, amp: 0.040, speed: 1.18, phase: 1.1, fn: "cos" },
      { n: 5, amp: 0.022, speed: -1.04, phase: 4.2, fn: "sin" },
    ],
  },
];

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function parseColorTuple(color) {
  if (Array.isArray(color) && color.length >= 3) {
    return color.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))));
  }
  if (typeof color === "string") {
    const trimmed = color.trim();
    if (trimmed.startsWith("#")) {
      const digits = trimmed.slice(1);
      const pairs = digits.length === 3
        ? Array.from(digits, (d) => d + d)
        : digits.match(/../g);
      if (pairs && pairs.length >= 3) {
        return pairs.slice(0, 3).map((pair) => Number.parseInt(pair, 16) || 0);
      }
    }
    const nums = trimmed.match(/\d+(\.\d+)?/g);
    if (nums && nums.length >= 3) {
      return nums.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))));
    }
  }
  return [255, 214, 0];
}

function mixRgbTuple(a, b, weight) {
  const t = clamp01(weight);
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function normalizeWavePalette(colors) {
  const parsed = (Array.isArray(colors) && colors.length ? colors : ["#FFD600", "#FF2E93", "#7B2CBF"])
    .map(parseColorTuple);
  const c0 = parsed[0];
  const c1 = parsed[1] || mixRgbTuple(c0, [255, 46, 147], 0.55);
  const c2 = parsed[2] || mixRgbTuple(c1, [82, 42, 180], 0.65);
  const c3 = parsed[3] || mixRgbTuple(mixRgbTuple(c0, c1, 0.45), [255, 232, 200], 0.24);
  return [c0, c1, c2, c3];
}

function rgbaColor(rgb, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${a.toFixed(4)})`;
}

function traceClosedHarmonicContour(ctx, radius, harmonics, time, wobbleDepth, steps = 96) {
  const pts = new Array(steps);
  const stepAngle = (Math.PI * 2) / steps;
  for (let i = 0; i < steps; i += 1) {
    const angle = i * stepAngle;
    let mod = 0;
    for (let hIdx = 0; hIdx < harmonics.length; hIdx += 1) {
      const h = harmonics[hIdx];
      const arg = h.n * angle + time * h.speed + h.phase;
      mod += h.amp * (h.fn === "cos" ? Math.cos(arg) : Math.sin(arg));
    }
    const r = radius * (1 + wobbleDepth * mod);
    pts[i] = [Math.cos(angle) * r, Math.sin(angle) * r];
  }

  ctx.beginPath();
  const last = pts[steps - 1];
  const first = pts[0];
  ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
  for (let i = 0; i < steps; i += 1) {
    const curr = pts[i];
    const next = pts[(i + 1) % steps];
    ctx.quadraticCurveTo(curr[0], curr[1], (curr[0] + next[0]) * 0.5, (curr[1] + next[1]) * 0.5);
  }
  ctx.closePath();
}

class WaveVisualizer {
  constructor(canvas, container = canvas.parentElement) {
    this.hardwareCanvas = canvas;
    this.canvas = canvas;
    this.container = container || canvas.parentElement;
    this.fallbackCanvas = null;
    this.glowCanvas = null;
    this.glowCtx = null;
    this.ctx = null;
    this.gpu = null;
    this.hardwareRenderer = null;
    this.desktop = false;
    this.palette = null;
    this.fromPalette = null;
    this.targetPalette = null;
    this.paletteBlend = 1;
    this.visible = false;
    this.playing = false;
    this.reactive = false;
    this.reduced = false;
    this.wallpaper = false;
    this.frame = null;
    this.lastFrame = 0;
    this.time = 0;
    this.spin = 0;
    this.open = 0;
    this.pulse = 0;
    this.pulseSpring = 0;
    this.pulseVel = 0;
    this.playBloom = 0;
    this.playBloomVel = 0;
    this.bassPeak = 0.08;
    this.bassFloor = 0;
    this.bassFast = 0;
    this.mid = 0;
    this.treble = 0;
    this.spectrum = [0, 0, 0];
    this.lastSpectrumAt = 0;
    this.size = { width: 0, height: 0 };
    this.centerOffsetNorm = 0;

    // Web Audio API (AudioContext + AnalyserNode) support for <audio> playback streams.
    this.audioElement = null;
    this.audioCtx = null;
    this.audioAnalyser = null;
    this.audioFreqData = null;
    this.audioAnalyserBlocked = false;
    this.audioZeroSince = 0;

    this.drawFrame = this.drawFrame.bind(this);
    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      this.resize(entry?.contentRect);
    });
    if (this.container) this.resizeObserver.observe(this.container);
    this.initRenderer();
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.hardwareRenderer = null;
      this.selectRenderer();
    });
    canvas.addEventListener("webglcontextrestored", () => this.initRenderer());
  }

  initRenderer() {
    const canvas = this.hardwareCanvas;
    const gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    });
    if (gl) {
      try {
        this.hardwareRenderer = new WaveFieldRenderer(canvas, gl);
      } catch (error) {
        console.warn("Wave WebGL renderer", error);
      }
    }
    this.selectRenderer();
  }

  selectRenderer() {
    this.gpu = this.desktop ? null : this.hardwareRenderer;
    this.hardwareCanvas.classList.toggle("hidden", !this.gpu);
    if (this.gpu) {
      this.fallbackCanvas?.classList.add("hidden");
      this.canvas = this.hardwareCanvas;
      this.ctx = this.gpu.gl;
      this.resize();
      return;
    }
    if (!this.fallbackCanvas) {
      this.fallbackCanvas = document.createElement("canvas");
      this.fallbackCanvas.className = "wave-cloud";
      this.fallbackCanvas.setAttribute("aria-hidden", "true");
      this.hardwareCanvas.after(this.fallbackCanvas);
    }
    this.fallbackCanvas.classList.remove("hidden");
    this.canvas = this.fallbackCanvas;
    this.ctx = this.canvas.getContext("2d");
    this.resize();
  }

  ensureGlowBuffer(width, height) {
    const gw = Math.max(1, Math.min(640, Math.round(width * 0.52)));
    const gh = Math.max(1, Math.min(480, Math.round(height * 0.52)));
    if (!this.glowCanvas) {
      this.glowCanvas = document.createElement("canvas");
      this.glowCtx = this.glowCanvas.getContext("2d");
    }
    if (this.glowCanvas.width !== gw || this.glowCanvas.height !== gh) {
      this.glowCanvas.width = gw;
      this.glowCanvas.height = gh;
    }
    return { canvas: this.glowCanvas, ctx: this.glowCtx, width: gw, height: gh };
  }

  resumeAudioContext() {
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
  }

  attachAudioElement(audioElement) {
    if (!audioElement || audioElement === this.audioElement) return;
    this.audioElement = audioElement;
    this.audioAnalyserBlocked = false;
    this.audioZeroSince = 0;

    try {
      if (!audioElement.crossOrigin && !audioElement.currentSrc) {
        audioElement.crossOrigin = "anonymous";
      }
    } catch {
      // Ignore read-only/CORS errors on existing media element.
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      this.audioAnalyserBlocked = true;
      return;
    }

    try {
      let entry = WAVE_AUDIO_SOURCES.get(audioElement);
      if (!entry) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(audioElement);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        entry = { ctx, source, analyser };
        WAVE_AUDIO_SOURCES.set(audioElement, entry);
      }
      this.audioCtx = entry.ctx;
      this.audioAnalyser = entry.analyser;
      this.audioFreqData = new Uint8Array(entry.analyser.frequencyBinCount);
      this.resumeAudioContext();
    } catch {
      // CORS taint or single-use media source restriction -> gracefully fall back.
      this.audioAnalyserBlocked = true;
      this.audioAnalyser = null;
      this.audioFreqData = null;
    }
  }

  readWebAudioSpectrum(now) {
    if (!this.audioElement) {
      const candidate = document.querySelector("audio");
      if (candidate) this.attachAudioElement(candidate);
    }
    if (
      !this.audioElement
      || this.audioAnalyserBlocked
      || !this.audioAnalyser
      || !this.audioFreqData
      || this.audioElement.paused
      || this.audioElement.ended
    ) {
      return null;
    }

    if (this.audioCtx?.state === "suspended") {
      this.resumeAudioContext();
      return null;
    }

    try {
      this.audioAnalyser.getByteFrequencyData(this.audioFreqData);
      const bins = this.audioFreqData;
      const sampleRate = this.audioCtx?.sampleRate || 48000;
      const hzPerBin = sampleRate / this.audioAnalyser.fftSize;

      // Focus explicitly on 20-120 Hz sub-bass / kick bins.
      const bassLow = Math.max(1, Math.floor(20 / hzPerBin));
      const bassHigh = Math.min(bins.length - 1, Math.max(bassLow + 1, Math.ceil(120 / hzPerBin)));
      let bassSum = 0;
      let bassPeakBin = 0;
      for (let i = bassLow; i <= bassHigh; i += 1) {
        bassSum += bins[i];
        if (bins[i] > bassPeakBin) bassPeakBin = bins[i];
      }
      const bassAvg = bassSum / ((bassHigh - bassLow + 1) * 255);
      const bass = bassAvg * 0.55 + (bassPeakBin / 255) * 0.45;

      const midLow = Math.max(bassHigh + 1, Math.floor(250 / hzPerBin));
      const midHigh = Math.min(bins.length - 1, Math.ceil(2200 / hzPerBin));
      let midSum = 0;
      for (let i = midLow; i <= midHigh; i += 1) midSum += bins[i];
      const mid = midSum / (Math.max(1, midHigh - midLow + 1) * 255);

      const trebleLow = Math.max(midHigh + 1, Math.floor(3200 / hzPerBin));
      const trebleHigh = Math.min(bins.length - 1, Math.ceil(9000 / hzPerBin));
      let trebleSum = 0;
      for (let i = trebleLow; i <= trebleHigh; i += 1) trebleSum += bins[i];
      const treble = trebleSum / (Math.max(1, trebleHigh - trebleLow + 1) * 255);

      if (bass + mid + treble < 0.002) {
        if (!this.audioZeroSince) this.audioZeroSince = now;
        if (now - this.audioZeroSince > 1200) {
          this.audioAnalyserBlocked = true;
          return null;
        }
      } else {
        this.audioZeroSince = 0;
      }

      return {
        bass: bass * 0.36,
        mid: mid * 0.28,
        treble: treble * 0.22,
      };
    } catch {
      this.audioAnalyserBlocked = true;
      return null;
    }
  }

  sampleSineSpectrum(t) {
    const kick = Math.pow(0.5 + 0.5 * Math.sin(t * 2.15), 3.4);
    const swell = 0.5 + 0.5 * Math.sin(t * 0.85 + 0.7);
    const groove = 0.5 + 0.5 * Math.sin(t * 1.45 + 1.9);
    return {
      bass: 0.036 + 0.068 * kick + 0.022 * swell,
      mid: 0.030 + 0.026 * groove + 0.014 * Math.cos(t * 2.35),
      treble: 0.018 + 0.016 * (0.5 + 0.5 * Math.sin(t * 2.75 + 2.1)),
    };
  }

  updateMetrics(rect) {
    const box = rect && rect.width > 0 && rect.height > 0 ? rect : this.canvas.getBoundingClientRect();
    this.size = { width: box.width, height: box.height };
    this.centerOffsetNorm = 0;
  }

  resize(rect) {
    this.updateMetrics(rect);
    if (this.visible) this.paint();
  }

  setPalette(colors) {
    const nextTarget = normalizeWavePalette(colors);
    const changed = !this.targetPalette
      || nextTarget.some((rgb, i) => rgb.some((channel, j) => channel !== this.targetPalette[i][j]));

    if (!this.palette || this.reduced) {
      this.targetPalette = nextTarget;
      this.palette = nextTarget.map((rgb) => [...rgb]);
      this.fromPalette = null;
      this.paletteBlend = 1;
      if (this.visible && this.reduced) this.paint();
      return;
    }

    if (changed) {
      this.fromPalette = this.palette.map((rgb) => [...rgb]);
      this.targetPalette = nextTarget;
      this.paletteBlend = 0;
    }

    if (this.visible && !this.reduced && this.ctx && this.frame === null) {
      this.lastFrame = 0;
      this.frame = requestAnimationFrame(this.drawFrame);
    }
  }

  setWallpaper(visible) {
    if (this.wallpaper === visible) return;
    this.wallpaper = visible;
    if (this.visible) this.paint();
  }

  setSpectrum({ bass, mid, treble }) {
    if (this.visible && this.playing && this.reactive && !this.reduced) {
      this.spectrum = [bass, mid, treble].map((value) => (Number.isFinite(value) ? Math.max(value, 0) : 0));
      this.lastSpectrumAt = performance.now();
    }
  }

  setState({ visible, playing, reactive, reduced, desktop }) {
    const rendererChanged = desktop !== this.desktop;
    const startedPlaying = !this.playing && playing;
    const refreshStill = reduced && (rendererChanged || !this.reduced || !this.visible || this.playing !== playing);
    this.desktop = desktop;
    this.visible = visible;
    this.playing = playing;
    this.reactive = reactive;
    this.reduced = reduced;
    if (rendererChanged) this.selectRenderer();
    if (visible) this.updateMetrics();
    if (!visible || !playing || !reactive || reduced) {
      this.spectrum = [0, 0, 0];
    }
    if (playing) {
      this.resumeAudioContext();
    }
    if (startedPlaying && visible && !reduced) {
      this.playBloomVel = Math.max(this.playBloomVel, 3.15);
    }

    if (!visible || reduced || !this.ctx) {
      if (this.frame !== null) {
        cancelAnimationFrame(this.frame);
        this.frame = null;
      }
      this.lastFrame = 0;
      if (visible && refreshStill) {
        if (this.targetPalette) {
          this.palette = this.targetPalette.map((rgb) => [...rgb]);
          this.fromPalette = null;
          this.paletteBlend = 1;
        }
        this.pulse = 0;
        this.pulseSpring = 0;
        this.pulseVel = 0;
        this.playBloom = 0;
        this.playBloomVel = 0;
        this.bassFast = 0;
        this.bassFloor = 0;
        this.mid = 0;
        this.treble = 0;
        this.open = playing ? 0.42 : 0;
        this.paint();
      }
    } else if (this.frame === null) {
      this.lastFrame = 0;
      this.paint();
      this.frame = requestAnimationFrame(this.drawFrame);
    }
  }

  drawFrame(now) {
    if (!this.visible || this.reduced) {
      this.frame = null;
      return;
    }
    this.frame = requestAnimationFrame(this.drawFrame);

    const minInterval = this.playing || this.open > 0.04 || this.paletteBlend < 1 ? 14 : 32;
    const elapsed = this.lastFrame ? now - this.lastFrame : 16;
    if (this.lastFrame && elapsed < minInterval) return;
    this.lastFrame = now;
    const dt = Math.min(elapsed, 60) / 1000;
    const approach = (current, target, time) => current + (target - current) * (1 - Math.exp(-dt / time));

    // Resolve audio bands: Web Audio AnalyserNode (<audio>) -> Rust 20-120 Hz stream -> sine fallback.
    const clock = performance.now();
    let rawBands = this.spectrum;
    if (this.playing && this.reactive) {
      const webAudio = this.readWebAudioSpectrum(clock);
      if (webAudio) {
        rawBands = [webAudio.bass, webAudio.mid, webAudio.treble];
      } else if (!this.lastSpectrumAt || clock - this.lastSpectrumAt > 450) {
        const fallback = this.sampleSineSpectrum(clock * 0.001);
        rawBands = [fallback.bass, fallback.mid, fallback.treble];
      }
    } else if (this.playing) {
      const calm = this.sampleSineSpectrum(clock * 0.00075);
      rawBands = [calm.bass * 0.45, calm.mid * 0.45, calm.treble * 0.45];
    } else {
      rawBands = [0, 0, 0];
    }

    const [rawBass, rawMid, rawTreble] = rawBands;
    this.bassPeak = approach(
      this.bassPeak,
      Math.max(0.05, rawBass * 1.12),
      rawBass > this.bassPeak ? 0.07 : 3.2,
    );
    const bassScaled = this.playing
      ? Math.min(1.3, (rawBass / this.bassPeak) * 0.82 + (1 - Math.exp(-rawBass * 11.5)) * 0.25)
      : 0;
    const midNorm = this.playing ? 1 - Math.exp(-rawMid * 10.5) : 0;
    const trebleNorm = this.playing ? 1 - Math.exp(-rawTreble * 13.0) : 0;

    // Fast-attack / slow-valley floor tracker isolates 20-120 Hz kick hits cleanly in rhythm.
    this.bassFloor = approach(
      this.bassFloor,
      bassScaled,
      bassScaled < this.bassFloor ? 0.16 : 0.85,
    );
    this.bassFast = approach(
      this.bassFast,
      bassScaled,
      bassScaled > this.bassFast ? 0.010 : 0.065,
    );
    const onset = Math.max(0, this.bassFast - this.bassFloor * 0.72);
    const beatTarget = this.playing && this.reactive
      ? Math.min(1.35, Math.pow(onset * 1.85, 1.20) + Math.max(0, bassScaled - 0.65) * 0.30)
      : 0;

    // Sharp fast attack (~12ms) and clean musical decay (~125ms) so beats pop strictly in rhythm.
    this.pulse = approach(this.pulse, Math.min(1.15, beatTarget), beatTarget > this.pulse ? 0.012 : 0.125);

    // Damped spring gives kick hits an elastic, buoyant swell strictly on the beat.
    const pulseAccel = (this.pulse - this.pulseSpring) * 185 - this.pulseVel * 14.2;
    this.pulseVel += pulseAccel * dt;
    this.pulseSpring = Math.max(-0.14, Math.min(1.45, this.pulseSpring + this.pulseVel * dt));

    // Play-unfold bloom spring flares gracefully when starting playback from pause/idle.
    const bloomAccel = -this.playBloom * 34 - this.playBloomVel * 8.2;
    this.playBloomVel += bloomAccel * dt;
    this.playBloom = Math.max(-0.08, Math.min(0.45, this.playBloom + this.playBloomVel * dt));

    this.mid = approach(this.mid, midNorm, 0.14);
    this.treble = approach(this.treble, trebleNorm, 0.11);

    const targetOpen = this.playing
      ? Math.min(1.04, 0.60 + 0.26 * Math.min(1, bassScaled) + 0.12 * this.mid + 0.04 * this.treble)
      : 0;
    this.open = approach(this.open, targetOpen, this.playing ? 0.28 : 0.42);

    const beatEnergy = Math.max(0, this.pulse * 0.65 + this.pulseSpring * 0.45);
    const motion = this.playing
      ? 0.75 + 0.48 * this.open + 0.42 * this.mid + 0.34 * beatEnergy
      : 0.24 + 0.45 * this.open;
    this.time += dt * motion;
    this.spin += dt * motion * (0.15 + 0.34 * this.mid);

    // Smooth 1.25s ease-in-out recolor transition across all layers.
    if (this.palette && this.targetPalette && this.paletteBlend < 1 && this.fromPalette) {
      this.paletteBlend = Math.min(1, this.paletteBlend + dt / PALETTE_TRANSITION_SEC);
      const t = this.paletteBlend * this.paletteBlend * (3 - 2 * this.paletteBlend);
      for (let i = 0; i < this.palette.length; i += 1) {
        for (let j = 0; j < 3; j += 1) {
          this.palette[i][j] = this.fromPalette[i][j] + (this.targetPalette[i][j] - this.fromPalette[i][j]) * t;
        }
      }
      if (this.paletteBlend >= 1) {
        this.fromPalette = null;
      }
    }

    this.paint();
  }

  paint() {
    if (!this.ctx || !this.palette || !this.visible || !this.size.width || !this.size.height) return;
    if (this.gpu) this.gpu.paint(this.size, this);
    else this.paintFallback();
  }

  paintFallback() {
    const { ctx, canvas, size } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const scale = Math.min(dpr, Math.sqrt(1100000 / Math.max(1, size.width * size.height)));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    this.paintPlasmaJellyfish(width, height);
  }

  paintPlasmaJellyfish(width, height) {
    const { ctx, palette, reduced } = this;
    const t = reduced ? 0 : this.time;
    const spin = reduced ? 0 : this.spin;
    const open = clamp01(this.open);
    const openEase = open * open * (3 - 2 * open);
    const beatEnergy = Math.max(0, this.pulse * 0.65 + this.pulseSpring * 0.45);
    const bloom = Math.max(0, this.playBloom);
    const mid = this.mid;
    const treble = this.treble;
    const wallpaperFactor = this.wallpaper ? 0.78 : 1;

    const breath = reduced ? 1 : 1 + 0.042 * Math.sin(t * 0.95) + 0.020 * Math.cos(t * 1.55);
    const scale = (0.39 + 0.45 * openEase + 0.34 * beatEnergy + 0.22 * bloom) * breath;
    const orbitSpread = 0.14 + 0.86 * openEase + 0.22 * beatEnergy + 0.14 * bloom;
    const glowEnergy = 0.42 + 0.50 * openEase + 0.48 * beatEnergy;

    const layerColor = (idxA, idxB, mixAmount) => mixRgbTuple(palette[idxA], palette[idxB], mixAmount);

    // --- Pass 1: Soft blurred multi-color plasma glow rendered into offscreen buffer ---
    const glow = this.ensureGlowBuffer(width, height);
    const gCtx = glow.ctx;
    if (gCtx) {
      const gUnit = Math.min(glow.width, glow.height) * 0.36;
      gCtx.setTransform(1, 0, 0, 1, 0, 0);
      gCtx.globalCompositeOperation = "source-over";
      gCtx.clearRect(0, 0, glow.width, glow.height);
      gCtx.setTransform(gUnit, 0, 0, gUnit, glow.width * 0.5, glow.height * 0.5);

      gCtx.globalCompositeOperation = "screen";
      const auraSpecs = [
        { x: -0.14, y: -0.08, r: 1.06, c: layerColor(2, 0, 0.25), alpha: 0.15 },
        { x: 0.16, y: 0.10, r: 1.00, c: layerColor(1, 3, 0.35), alpha: 0.14 },
      ];
      for (let i = 0; i < auraSpecs.length; i += 1) {
        const spec = auraSpecs[i];
        const driftX = spec.x * orbitSpread + 0.08 * Math.sin(t * 0.34 + i * 2.1);
        const driftY = spec.y * orbitSpread + 0.07 * Math.cos(t * 0.41 + i * 1.4);
        const r = spec.r * scale * (1 + 0.22 * beatEnergy);
        const a = (spec.alpha + 0.12 * openEase + 0.26 * beatEnergy) * wallpaperFactor;
        const grad = gCtx.createRadialGradient(driftX, driftY, 0, driftX, driftY, r);
        grad.addColorStop(0, rgbaColor(spec.c, a));
        grad.addColorStop(0.45, rgbaColor(spec.c, a * 0.45));
        grad.addColorStop(1, rgbaColor(spec.c, 0));
        gCtx.fillStyle = grad;
        gCtx.fillRect(driftX - r, driftY - r, r * 2, r * 2);
      }

      for (let i = 0; i < WAVE_PLASMA_BLOBS.length; i += 1) {
        const b = WAVE_PLASMA_BLOBS[i];
        const ox = (b.ax * Math.sin(t * b.wx1 + b.px) + b.bx * Math.cos(t * b.wx2 - b.px * 0.5)) * scale * orbitSpread;
        const oy = (b.ay * Math.sin(t * b.wy1 + b.py) + b.by * Math.cos(t * b.wy2 + b.py * 0.6)) * scale * orbitSpread;

        const rot = b.rotBase + spin * b.rotRate + 0.46 * Math.sin(t * b.rotWave + i * 1.3);
        const stretchWave = 0.22 * Math.sin(t * (0.62 + i * 0.09) + i * 1.4);
        const squashWave = 0.16 * Math.cos(t * (0.51 + i * 0.07) + i * 2.1);
        const stretchFactor = 1 + (b.stretch - 1) * (0.28 + 0.72 * openEase);
        const sx = stretchFactor * (1 + stretchWave + 0.26 * mid + 0.18 * beatEnergy);
        const sy = (1 / Math.sqrt(stretchFactor)) * (1 + squashWave - 0.09 * mid);

        const radius = b.radius * scale * (1 + 0.14 * Math.sin(t * b.sizeWave + i * 1.9) + 0.22 * beatEnergy);
        const color = layerColor(b.colorA, b.colorB, b.mix + 0.16 * Math.sin(t * 0.48 + i));
        const power = (b.alpha * (0.44 + 0.46 * glowEnergy) + 0.26 * beatEnergy) * wallpaperFactor;

        gCtx.save();
        gCtx.translate(ox, oy);
        gCtx.rotate(rot);
        gCtx.scale(sx, sy);

        const grad = gCtx.createRadialGradient(0, 0, 0, 0, 0, radius);
        grad.addColorStop(0, rgbaColor(color, Math.min(0.95, power)));
        grad.addColorStop(0.28, rgbaColor(color, Math.min(0.85, power * 0.78)));
        grad.addColorStop(0.56, rgbaColor(color, Math.min(0.55, power * 0.38)));
        grad.addColorStop(0.82, rgbaColor(color, Math.min(0.20, power * 0.10)));
        grad.addColorStop(1, rgbaColor(color, 0));

        gCtx.fillStyle = grad;
        gCtx.fillRect(-radius, -radius, radius * 2, radius * 2);
        gCtx.restore();
      }

      // Luminous inner core & soft ribbons inside the plasma buffer.
      gCtx.globalCompositeOperation = "lighter";
      if (!reduced && (openEase > 0.06 || beatEnergy > 0.04)) {
        const ribbonStrength = (0.14 + 0.22 * openEase + 0.28 * beatEnergy + 0.10 * mid) * wallpaperFactor;
        for (let rIdx = 0; rIdx < 3; rIdx += 1) {
          const angle = spin * (rIdx % 2 === 0 ? 0.52 : -0.44) + rIdx * 2.09;
          const sway = Math.sin(t * (0.85 + rIdx * 0.17) + rIdx * 1.7) * 0.26;
          const rScale = scale * (0.86 + 0.14 * rIdx * 0.35 + 0.16 * beatEnergy);
          const startColor = palette[rIdx % 3];
          const endColor = palette[(rIdx + 1) % 4];

          gCtx.save();
          gCtx.rotate(angle);
          gCtx.scale(rScale, rScale * (0.82 + 0.22 * mid));
          const ribbonGrad = gCtx.createLinearGradient(-0.95, -0.5, 0.95, 0.5);
          ribbonGrad.addColorStop(0, rgbaColor(startColor, 0));
          ribbonGrad.addColorStop(0.32, rgbaColor(startColor, ribbonStrength));
          ribbonGrad.addColorStop(0.68, rgbaColor(endColor, ribbonStrength * 0.92));
          ribbonGrad.addColorStop(1, rgbaColor(endColor, 0));

          gCtx.beginPath();
          gCtx.moveTo(-0.95, -0.28 + sway * 0.4);
          gCtx.bezierCurveTo(-0.42, -0.68 - sway, 0.26, 0.58 + sway, 0.92, 0.22 - sway * 0.35);
          gCtx.lineCap = "round";
          gCtx.lineJoin = "round";
          gCtx.lineWidth = 0.22 + 0.09 * beatEnergy;
          gCtx.strokeStyle = ribbonGrad;
          gCtx.stroke();
          gCtx.restore();
        }
      }

      const coreX = 0.05 * orbitSpread * Math.sin(t * 0.72);
      const coreY = 0.04 * orbitSpread * Math.cos(t * 0.64);
      const coreRadius = scale * (0.48 + 0.24 * beatEnergy + 0.12 * bloom);
      const coreTone = mixRgbTuple(
        mixRgbTuple(palette[2], palette[3], 0.48),
        [255, 246, 238],
        0.10 + 0.16 * treble + 0.18 * beatEnergy,
      );
      const coreAlpha = (0.24 + 0.18 * openEase + 0.44 * beatEnergy + 0.16 * bloom) * wallpaperFactor;

      gCtx.save();
      gCtx.translate(coreX, coreY);
      gCtx.rotate(spin * 0.45);
      gCtx.scale(1.18 + 0.16 * Math.sin(t * 1.1), 0.86 + 0.14 * Math.cos(t * 0.9));
      const coreGrad = gCtx.createRadialGradient(0, 0, 0, 0, 0, coreRadius);
      coreGrad.addColorStop(0, rgbaColor(coreTone, Math.min(0.90, coreAlpha)));
      coreGrad.addColorStop(0.45, rgbaColor(palette[2], Math.min(0.68, coreAlpha * 0.56)));
      coreGrad.addColorStop(1, rgbaColor(palette[0], 0));
      gCtx.fillStyle = coreGrad;
      gCtx.fillRect(-coreRadius, -coreRadius, coreRadius * 2, coreRadius * 2);
      gCtx.restore();
    }

    // Composite blurred plasma buffer onto main canvas.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.clearRect(0, 0, width, height);
    if (glow.canvas) {
      ctx.save();
      ctx.filter = "blur(22px) saturate(1.16)";
      ctx.drawImage(glow.canvas, 0, 0, width, height);
      ctx.restore();
    }

    // --- Pass 2: Volumetric translucent liquid membranes with gradient rim light ---
    const unit = Math.min(width, height) * 0.36;
    ctx.setTransform(unit, 0, 0, unit, width * 0.5, height * 0.5);

    const wobbleDepth = (0.28 + 0.72 * openEase) * (1 + 0.38 * mid + 0.42 * beatEnergy);
    const membraneCount = WAVE_LIQUID_MEMBRANES.length;

    for (let m = 0; m < membraneCount; m += 1) {
      const mem = WAVE_LIQUID_MEMBRANES[m];
      const dx = mem.driftAx * orbitSpread * Math.sin(t * mem.driftWx + mem.driftPhase);
      const dy = mem.driftAy * orbitSpread * Math.cos(t * mem.driftWy + mem.driftPhase * 0.7);
      const memRadius = mem.radius * scale * (1 + 0.08 * beatEnergy);
      const rot = spin * mem.rotRate + 0.25 * Math.sin(t * 0.42 + m * 1.5);

      const baseTone = palette[mem.colorIdx % 4];
      const rimTone = palette[mem.rimIdx % 4];
      const highlightTone = mixRgbTuple(rimTone, [255, 248, 240], 0.36 + 0.16 * treble);
      const midRimTone = mixRgbTuple(baseTone, rimTone, 0.55);

      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(rot);

      traceClosedHarmonicContour(ctx, memRadius, mem.harmonics, t, wobbleDepth, 96);

      // Translucent volumetric interior with Fresnel-like edge brightening.
      ctx.globalCompositeOperation = "screen";
      ctx.filter = "none";
      const fillAlpha = (mem.fillAlpha * (0.48 + 0.52 * openEase) + 0.16 * beatEnergy) * wallpaperFactor;
      const bodyGrad = ctx.createRadialGradient(
        -memRadius * 0.28, -memRadius * 0.28, memRadius * 0.05,
        0, 0, memRadius * 1.18,
      );
      bodyGrad.addColorStop(0, rgbaColor(highlightTone, Math.min(0.32, fillAlpha * 0.85)));
      bodyGrad.addColorStop(0.54, rgbaColor(baseTone, Math.min(0.18, fillAlpha * 0.36)));
      bodyGrad.addColorStop(0.84, rgbaColor(baseTone, Math.min(0.36, fillAlpha * 0.92)));
      bodyGrad.addColorStop(1, rgbaColor(rimTone, Math.min(0.52, fillAlpha * 1.35)));
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Rotating directional gradient rim light (soft outer halo + silky inner specular contour).
      const rimAngle = spin * 0.55 + m * 2.05;
      const rx = Math.cos(rimAngle) * memRadius * 1.05;
      const ry = Math.sin(rimAngle) * memRadius * 1.05;
      const rimGrad = ctx.createLinearGradient(-rx, -ry, rx, ry);
      const brightRim = Math.min(0.88, (mem.rimAlpha * (0.45 + 0.55 * openEase) + 0.44 * beatEnergy) * wallpaperFactor);
      const softRim = brightRim * 0.52;
      const shadowRim = brightRim * 0.10;

      rimGrad.addColorStop(0, rgbaColor(highlightTone, brightRim));
      rimGrad.addColorStop(0.35, rgbaColor(midRimTone, softRim));
      rimGrad.addColorStop(0.72, rgbaColor(baseTone, shadowRim));
      rimGrad.addColorStop(1, rgbaColor(rimTone, softRim * 0.72));

      ctx.globalCompositeOperation = "lighter";
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // Soft outer rim bloom.
      ctx.filter = "blur(5px)";
      ctx.lineWidth = mem.rimWidth * 3.4 * (1 + 0.35 * beatEnergy);
      ctx.strokeStyle = rimGrad;
      ctx.stroke();

      // Crisp-feathered liquid contour highlight.
      ctx.filter = "blur(0.75px)";
      ctx.lineWidth = mem.rimWidth * (1 + 0.25 * beatEnergy);
      ctx.strokeStyle = rimGrad;
      ctx.stroke();

      ctx.restore();
    }

    ctx.filter = "none";
  }
}
