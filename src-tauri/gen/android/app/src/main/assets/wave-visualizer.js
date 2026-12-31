/* Organic multi-layer plasma + volumetric harmonic liquid membrane renderer for the Wave view.
 * Reacts to real-time 20-120 Hz bass/mid/treble spectrum (Rust DSP stream or Web Audio API AnalyserNode)
 * with an automatic smooth sine-wave fallback. */

const WAVE_AUDIO_SOURCES = new WeakMap();
const PALETTE_TRANSITION_SEC = 1.2;

function isWaveRenderSuspended() {
  return Boolean(document.hidden || document.body?.classList.contains("window-hidden"));
}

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

function rgbToHslTuple(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgbTuple(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function ensureVibrantWaveColor(rgb, index = 0) {
  const [h, s, l] = rgbToHslTuple(rgb[0], rgb[1], rgb[2]);
  if (s < 0.08) {
    // Preserve pure white / silver / gray achromatic accents without shifting hue to blue/violet.
    const stops = [0.96, 0.78, 0.62, 1.0];
    const baseL = l >= 0.85
      ? stops[index % 4]
      : Math.max(0.46, Math.min(0.96, l * (0.82 + 0.18 * stops[index % 4])));
    const v = Math.round(baseL * 255);
    return [v, v, v];
  }
  const minSat = [0.56, 0.58, 0.62, 0.54][index % 4];
  const liftedS = Math.min(0.92, Math.max(minSat, s * 1.18 + 0.12));
  const minLight = [0.46, 0.48, 0.36, 0.58][index % 4];
  const maxLight = [0.72, 0.74, 0.62, 0.80][index % 4];
  let liftedL = Math.max(minLight, Math.min(maxLight, l < 0.38 ? minLight + l * 0.25 : l));
  let out = hslToRgbTuple(h, liftedS, liftedL);
  // Perceptual luminance lift ensures dark blue/violet/brown covers remain luminous.
  const luma = (0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2]) / 255;
  const minLuma = [0.24, 0.26, 0.16, 0.34][index % 4];
  if (luma < minLuma && liftedL < 0.78) {
    liftedL = Math.min(0.78, liftedL + (minLuma - luma) * 0.75);
    out = hslToRgbTuple(h, liftedS, liftedL);
  }
  return out;
}

function normalizeWavePalette(colors) {
  const parsed = (Array.isArray(colors) && colors.length ? colors : ["#FFD600", "#FF2E93", "#7B2CBF"])
    .map(parseColorTuple);
  const allAchromatic = parsed.every((rgb) => rgbToHslTuple(rgb[0], rgb[1], rgb[2])[1] < 0.08);
  if (allAchromatic) {
    const c0 = ensureVibrantWaveColor(parsed[0], 0);
    const c1 = ensureVibrantWaveColor(parsed[1] || mixRgbTuple(c0, [188, 188, 188], 0.6), 1);
    const c2 = ensureVibrantWaveColor(parsed[2] || mixRgbTuple(c0, [142, 142, 142], 0.7), 2);
    const c3 = ensureVibrantWaveColor(parsed[3] || [255, 255, 255], 3);
    return [c0, c1, c2, c3];
  }
  const c0 = ensureVibrantWaveColor(parsed[0], 0);
  const c1 = ensureVibrantWaveColor(parsed[1] || mixRgbTuple(c0, [255, 46, 147], 0.55), 1);
  const c2 = ensureVibrantWaveColor(parsed[2] || mixRgbTuple(c1, [82, 42, 180], 0.65), 2);
  const c3 = ensureVibrantWaveColor(parsed[3] || mixRgbTuple(mixRgbTuple(c0, c1, 0.45), [255, 232, 200], 0.24), 3);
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
    this.style = "webgl";
    this.webglLost = false;
    this.webglSupported = null;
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

    // Reusable state/buffers for the "jellyfish" preset (lazy-allocated, freed on style switch).
    this.jellyfishGlowCanvas = null;
    this.jellyfishGlowCtx = null;
    this.jellyfishMeshX = null;
    this.jellyfishMeshY = null;
    this.jellyfishWingX = null;
    this.jellyfishWingY = null;
    this.jellyfishCrests = null;
    this.jellyfishCrestTone = null;
    this.jellyfishCrestCount = 0;
    this.jellyfishParticles = null;
    this.jellyfishSprites = null;
    this.jellyfishSpriteKey = "";
    this.jellyfishCos = null;
    this.jellyfishSin = null;
    this.jellyfishMeshConfig = "";
    this.advanceJellyfishParticles = false;

    this.drawFrame = this.drawFrame.bind(this);
    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      this.resize(entry?.contentRect);
    });
    if (this.container) this.resizeObserver.observe(this.container);
    this.initRenderer();
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.webglLost = true;
      this.hardwareRenderer = null;
      this.gpu = null;
      this.selectRenderer();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.webglLost = false;
      this.initRenderer();
    });
  }

  initWebglRenderer() {
    if (this.hardwareRenderer) return this.hardwareRenderer;
    if (this.webglLost || this.webglSupported === false || typeof WaveFieldRenderer !== "function") return null;
    const attrs = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "default",
    };
    try {
      const gl = this.hardwareCanvas.getContext("webgl", attrs)
        || this.hardwareCanvas.getContext("experimental-webgl", attrs);
      if (!gl || gl.isContextLost()) {
        this.webglSupported = false;
        return null;
      }
      this.hardwareRenderer = new WaveFieldRenderer(this.hardwareCanvas, gl);
      this.webglSupported = true;
      return this.hardwareRenderer;
    } catch (error) {
      console.warn("WaveFieldRenderer unavailable, falling back to 2D canvas:", error);
      this.hardwareRenderer = null;
      this.webglSupported = false;
      return null;
    }
  }

  ensureFallbackCanvas() {
    if (!this.fallbackCanvas) {
      const fallback = document.createElement("canvas");
      fallback.className = this.hardwareCanvas.className;
      fallback.setAttribute("aria-hidden", "true");
      this.hardwareCanvas.after(fallback);
      this.fallbackCanvas = fallback;
      this.ctx = fallback.getContext("2d", { alpha: true });
    } else if (!this.ctx) {
      this.ctx = this.fallbackCanvas.getContext("2d", { alpha: true });
    }
    return this.ctx;
  }

  hasRenderer() {
    return Boolean(this.gpu || this.ctx);
  }

  initRenderer() {
    if ((this.style === "webgl" || this.style === "jellyfish") && !this.webglLost) {
      this.initWebglRenderer();
    }
    this.selectRenderer();
  }

  selectRenderer() {
    if ((this.style === "webgl" || this.style === "jellyfish") && !this.webglLost && this.initWebglRenderer()) {
      this.gpu = this.hardwareRenderer;
      this.hardwareCanvas.classList.remove("hidden");
      this.fallbackCanvas?.classList.add("hidden");
      this.canvas = this.hardwareCanvas;
    } else {
      this.gpu = null;
      this.ensureFallbackCanvas();
      this.hardwareCanvas.classList.add("hidden");
      this.fallbackCanvas?.classList.remove("hidden");
      this.canvas = this.fallbackCanvas || this.hardwareCanvas;
    }
    this.resize();
  }

  isMobileMode() {
    return !this.desktop || (typeof window !== "undefined" && window.innerWidth <= 768);
  }

  ensureGlowBuffer(width, height) {
    const mobile = this.isMobileMode();
    const ratio = mobile ? 0.5 : 0.52;
    const maxW = mobile ? 192 : 640;
    const maxH = mobile ? 192 : 480;
    const gw = Math.max(1, Math.min(maxW, Math.round(width * ratio)));
    const gh = Math.max(1, Math.min(maxH, Math.round(height * ratio)));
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
    let box = rect && rect.width > 0 && rect.height > 0 ? rect : this.canvas.getBoundingClientRect();
    if ((!box || !box.width || !box.height) && this.container) {
      box = this.container.getBoundingClientRect();
    }
    this.size = { width: box?.width || 0, height: box?.height || 0 };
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

    if (this.visible && !this.reduced && !isWaveRenderSuspended() && this.hasRenderer() && this.frame === null) {
      this.lastFrame = 0;
      this.frame = requestAnimationFrame(this.drawFrame);
    }
  }

  setWallpaper(visible) {
    if (this.wallpaper === visible) return;
    this.wallpaper = visible;
    if (this.visible && !isWaveRenderSuspended()) this.paint();
  }

  setSpectrum({ bass, mid, treble }) {
    if (this.visible && !isWaveRenderSuspended() && this.playing && this.reactive && !this.reduced) {
      this.spectrum = [bass, mid, treble].map((value) => (Number.isFinite(value) ? Math.max(value, 0) : 0));
      this.lastSpectrumAt = performance.now();
    }
  }

  setState({ visible, playing, reactive, reduced, desktop, style }) {
    const activeVisible = Boolean(visible) && !isWaveRenderSuspended();
    const profileChanged = desktop !== this.desktop;
    const nextStyle = ["webgl", "2d", "minimal", "jellyfish"].includes(style) ? style : this.style;
    const styleChanged = nextStyle !== this.style;
    const startedPlaying = !this.playing && playing;
    const refreshStill = reduced && (profileChanged || styleChanged || !this.reduced || !this.visible || this.playing !== playing);
    this.desktop = desktop;
    this.visible = activeVisible;
    this.playing = playing;
    this.reactive = reactive;
    this.reduced = reduced;
    if (styleChanged) {
      if (this.style === "jellyfish" && nextStyle !== "jellyfish") {
        this.releaseJellyfishResources();
        this.hardwareRenderer?.releaseJellyfish?.();
      }
      if (this.ctx && this.fallbackCanvas) {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.fallbackCanvas.width, this.fallbackCanvas.height);
      }
      this.style = nextStyle;
      this.lastFrame = 0;
      this.selectRenderer();
    }
    if (profileChanged) this.resize();
    if (activeVisible) this.updateMetrics();
    if (!activeVisible || !playing || !reactive || reduced) {
      this.spectrum = [0, 0, 0];
    }
    if (playing && activeVisible) {
      this.resumeAudioContext();
    }
    if (startedPlaying && activeVisible && !reduced) {
      this.playBloomVel = Math.max(this.playBloomVel, 3.15);
    }

    if (!activeVisible || reduced || !this.hasRenderer()) {
      if (this.frame !== null) {
        cancelAnimationFrame(this.frame);
        this.frame = null;
      }
      this.lastFrame = 0;
      if (activeVisible && refreshStill) {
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
    } else if (styleChanged) {
      this.paint();
    }
  }

  drawFrame(now) {
    if (!this.visible || this.reduced || isWaveRenderSuspended()) {
      this.frame = null;
      return;
    }
    this.frame = requestAnimationFrame(this.drawFrame);

    const activeMotion = this.playing || this.open > 0.04 || this.paletteBlend < 1;
    // Soft 60 FPS cap for 120-144 Hz panels (~15ms) with remainder compensation; never miss 60 Hz VSync.
    // Calm idle stays >= 30 FPS (<= 28ms); rAF stops completely when hidden, paused-off-view, or non-wave tab.
    const minInterval = activeMotion ? 15 : 28;
    const elapsed = this.lastFrame ? now - this.lastFrame : 16.67;
    if (this.lastFrame && elapsed < minInterval) return;
    this.lastFrame = this.lastFrame ? now - (elapsed % minInterval) : now;
    const dt = Math.min(elapsed, 50) / 1000;
    this.lastDt = dt;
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

    // Damped spring gives kick hits an elastic, buoyant bounce without inflating the scene.
    const pulseAccel = (this.pulse - this.pulseSpring) * 235 - this.pulseVel * 13.8;
    this.pulseVel += pulseAccel * dt;
    this.pulseSpring = Math.max(-0.22, Math.min(1.45, this.pulseSpring + this.pulseVel * dt));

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

    this.advanceJellyfishParticles = this.style === "jellyfish" && !this.gpu;
    this.paint();
    this.advanceJellyfishParticles = false;
  }

  paint() {
    if (!this.palette || !this.visible || isWaveRenderSuspended() || !this.size.width || !this.size.height) return;
    if (this.style === "minimal") {
      if (!this.ctx) this.ensureFallbackCanvas();
      if (this.ctx) this.paintMinimal();
      return;
    }
    if ((this.style === "webgl" || this.style === "jellyfish") && this.gpu && !this.webglLost) {
      if (this.gpu.gl.isContextLost()) {
        this.webglLost = true;
        this.hardwareRenderer = null;
        this.gpu = null;
        this.selectRenderer();
        if (this.ctx) this.paintFallback();
        return;
      }
      const isMobilePortrait = !this.desktop && this.size.width < this.size.height;
      const beat = Math.max(0, this.pulse * 0.45 + this.pulseSpring * 0.65);
      try {
        this.gpu.paint(this.size, {
          mode: this.style === "jellyfish" ? "jellyfish" : "silk",
          palette: this.palette,
          time: this.time,
          spin: this.spin,
          open: this.open,
          beat,
          bounce: this.pulseSpring,
          mid: this.mid,
          treble: this.treble,
          playBloom: Math.max(0, this.playBloom),
          reduced: this.reduced,
          wallpaper: this.wallpaper,
          mobile: this.isMobileMode(),
          centerOffsetNorm: this.centerOffsetNorm,
          centerOffsetY: isMobilePortrait ? 0.24 : 0,
        });
        return;
      } catch (error) {
        console.warn("WebGL wave paint failed, switching to 2D fallback:", error);
        try {
          this.hardwareRenderer?.destroy?.();
        } catch (_) {}
        this.webglLost = true;
        this.hardwareRenderer = null;
        this.gpu = null;
        this.selectRenderer();
      }
    }
    if (this.ctx) this.paintFallback();
  }

  paintMinimal() {
    const { canvas, ctx, palette, size, reduced } = this;
    const mobile = this.isMobileMode();
    const scale = mobile ? 0.45 : Math.min(1, Math.sqrt(420000 / Math.max(1, size.width * size.height)));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (ctx.filter && ctx.filter !== "none") ctx.filter = "none";
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, width, height);

    const t = reduced ? 0 : this.time;
    const open = clamp01(this.open);
    const openEase = open * open * (3 - 2 * open);
    const beatEnergy = Math.max(0, this.pulse * 0.4 + this.pulseSpring * 0.5);
    const wallpaperFactor = this.wallpaper ? 0.72 : 1;
    const isMobilePortrait = !this.desktop && width < height;
    const centerY = height * (isMobilePortrait ? 0.38 : 0.5);
    const baseRadius = Math.min(width, height) * (isMobilePortrait ? 0.46 : 0.38);
    const breath = reduced ? 1 : 1 + 0.032 * Math.sin(t * 0.65);
    const outerRadius = baseRadius * (0.76 + 0.24 * openEase) * breath;
    const innerRadius = outerRadius * (0.58 + 0.04 * beatEnergy);

    const outerColor = mixRgbTuple(palette[2], palette[1], 0.35);
    const outerAlpha = (0.24 + 0.16 * openEase + 0.08 * beatEnergy) * wallpaperFactor;
    const outerGrad = ctx.createRadialGradient(width * 0.5, centerY, 0, width * 0.5, centerY, outerRadius);
    outerGrad.addColorStop(0, rgbaColor(outerColor, outerAlpha));
    outerGrad.addColorStop(0.55, rgbaColor(palette[2], outerAlpha * 0.45));
    outerGrad.addColorStop(1, rgbaColor(palette[2], 0));
    ctx.fillStyle = outerGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = "screen";
    const coreColor = mixRgbTuple(palette[0], palette[3], 0.35 + 0.15 * beatEnergy);
    const coreAlpha = (0.28 + 0.20 * openEase + 0.16 * beatEnergy) * wallpaperFactor;
    const coreGrad = ctx.createRadialGradient(width * 0.5, centerY, 0, width * 0.5, centerY, innerRadius);
    coreGrad.addColorStop(0, rgbaColor(coreColor, coreAlpha));
    coreGrad.addColorStop(0.52, rgbaColor(palette[0], coreAlpha * 0.42));
    coreGrad.addColorStop(1, rgbaColor(palette[0], 0));
    ctx.fillStyle = coreGrad;
    ctx.fillRect(0, 0, width, height);
  }

  paintFallback() {
    const { canvas, size } = this;
    const mobile = this.isMobileMode();
    let width;
    let height;
    let dprScale = 1;
    if (this.style === "jellyfish") {
      const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
      const area = Math.max(1, size.width * size.height);
      dprScale = mobile
        ? Math.max(0.75, Math.min(dpr, Math.sqrt(520000 / area)))
        : Math.max(1, Math.min(dpr, Math.sqrt(2100000 / area)));
      width = Math.max(1, Math.round(size.width * dprScale));
      height = Math.max(1, Math.round(size.height * dprScale));
    } else if (mobile) {
      width = Math.max(1, Math.round(size.width * 0.5));
      height = Math.max(1, Math.round(size.height * 0.5));
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const scale = Math.min(dpr, Math.sqrt(1100000 / Math.max(1, size.width * size.height)));
      width = Math.max(1, Math.round(size.width * scale));
      height = Math.max(1, Math.round(size.height * scale));
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    if (this.style === "jellyfish") {
      this.paintNeonJellyfish(width, height, dprScale);
      return;
    }
    this.paintPlasmaJellyfish(width, height);
  }

  paintPlasmaJellyfish(width, height) {
    const { ctx, palette, reduced } = this;
    const mobile = this.isMobileMode();
    const t = reduced ? 0 : this.time;
    const spin = reduced ? 0 : this.spin;
    const open = clamp01(this.open);
    const openEase = open * open * (3 - 2 * open);
    const beatEnergy = Math.max(0, this.pulse * 0.65 + this.pulseSpring * 0.45);
    const bloom = Math.max(0, this.playBloom);
    const mid = this.mid;
    const treble = this.treble;
    const wallpaperFactor = this.wallpaper ? 0.78 : 1;
    const isMobilePortrait = !this.desktop && width < height;
    const unitScale = isMobilePortrait ? 0.58 : (!this.desktop ? 0.44 : 0.36);
    const centerYNorm = isMobilePortrait ? 0.38 : 0.5;

    const breath = reduced ? 1 : 1 + 0.042 * Math.sin(t * 0.95) + 0.020 * Math.cos(t * 1.55);
    const bounce = this.pulseSpring;
    const scale = (0.42 + 0.44 * openEase + 0.035 * beatEnergy + 0.14 * bloom) * breath;
    const orbitSpread = 0.16 + 0.84 * openEase + 0.035 * beatEnergy + 0.10 * bloom;
    const glowEnergy = 0.42 + 0.50 * openEase + 0.42 * beatEnergy;

    const layerColor = (idxA, idxB, mixAmount) => mixRgbTuple(palette[idxA], palette[idxB], mixAmount);

    // --- Pass 1: Soft blurred multi-color plasma glow rendered into offscreen buffer ---
    const glow = this.ensureGlowBuffer(width, height);
    const gCtx = glow.ctx;
    if (gCtx) {
      const gUnit = Math.min(glow.width, glow.height) * unitScale;
      gCtx.setTransform(1, 0, 0, 1, 0, 0);
      gCtx.globalCompositeOperation = "source-over";
      gCtx.clearRect(0, 0, glow.width, glow.height);
      gCtx.setTransform(gUnit, 0, 0, gUnit, glow.width * 0.5, glow.height * centerYNorm);

      gCtx.globalCompositeOperation = "screen";
      const auraSpecs = [
        { x: -0.14, y: -0.08, r: 1.06, c: layerColor(2, 0, 0.25), alpha: 0.15 },
        { x: 0.16, y: 0.10, r: 1.00, c: layerColor(1, 3, 0.35), alpha: 0.14 },
      ];
      for (let i = 0; i < auraSpecs.length; i += 1) {
        const spec = auraSpecs[i];
        const driftX = spec.x * orbitSpread + 0.08 * Math.sin(t * 0.34 + i * 2.1);
        const driftY = spec.y * orbitSpread + 0.07 * Math.cos(t * 0.41 + i * 1.4);
        const r = spec.r * scale * (1 + 0.03 * beatEnergy);
        const a = (spec.alpha + 0.12 * openEase + 0.24 * beatEnergy) * wallpaperFactor;
        const grad = gCtx.createRadialGradient(driftX, driftY, 0, driftX, driftY, r);
        grad.addColorStop(0, rgbaColor(spec.c, a));
        grad.addColorStop(0.45, rgbaColor(spec.c, a * 0.45));
        grad.addColorStop(1, rgbaColor(spec.c, 0));
        gCtx.fillStyle = grad;
        gCtx.fillRect(driftX - r, driftY - r, r * 2, r * 2);
      }

      const blobCount = mobile ? Math.min(4, WAVE_PLASMA_BLOBS.length) : WAVE_PLASMA_BLOBS.length;
      for (let i = 0; i < blobCount; i += 1) {
        const b = WAVE_PLASMA_BLOBS[i];
        const ox = (b.ax * Math.sin(t * b.wx1 + b.px) + b.bx * Math.cos(t * b.wx2 - b.px * 0.5)) * scale * orbitSpread;
        const oy = (b.ay * Math.sin(t * b.wy1 + b.py) + b.by * Math.cos(t * b.wy2 + b.py * 0.6)) * scale * orbitSpread;

        const rot = b.rotBase + spin * b.rotRate + 0.46 * Math.sin(t * b.rotWave + i * 1.3);
        const stretchWave = 0.22 * Math.sin(t * (0.62 + i * 0.09) + i * 1.4);
        const squashWave = 0.16 * Math.cos(t * (0.51 + i * 0.07) + i * 2.1);
        const stretchFactor = 1 + (b.stretch - 1) * (0.28 + 0.72 * openEase);
        const elasticSign = i % 2 === 0 ? 1 : -1;
        const sx = stretchFactor * (1 + stretchWave + 0.22 * mid + 0.13 * bounce * elasticSign);
        const sy = (1 / Math.sqrt(stretchFactor)) * (1 + squashWave - 0.09 * mid - 0.10 * bounce * elasticSign);

        const radius = b.radius * scale * (1 + 0.14 * Math.sin(t * b.sizeWave + i * 1.9) + 0.03 * beatEnergy) * (mobile ? 1.15 : 1);
        const color = layerColor(b.colorA, b.colorB, b.mix + 0.16 * Math.sin(t * 0.48 + i));
        const power = (b.alpha * (0.44 + 0.46 * glowEnergy) + 0.26 * beatEnergy) * wallpaperFactor;

        gCtx.save();
        gCtx.translate(ox, oy);
        gCtx.rotate(rot);
        gCtx.scale(sx, sy);

        const grad = gCtx.createRadialGradient(0, 0, 0, 0, 0, radius);
        if (mobile) {
          const peakAlpha = Math.min(0.45, power * 0.62);
          grad.addColorStop(0, rgbaColor(color, peakAlpha));
          grad.addColorStop(0.38, rgbaColor(color, peakAlpha * 0.56));
          grad.addColorStop(0.72, rgbaColor(color, peakAlpha * 0.18));
          grad.addColorStop(1, rgbaColor(color, 0));
        } else {
          grad.addColorStop(0, rgbaColor(color, Math.min(0.95, power)));
          grad.addColorStop(0.28, rgbaColor(color, Math.min(0.85, power * 0.78)));
          grad.addColorStop(0.56, rgbaColor(color, Math.min(0.55, power * 0.38)));
          grad.addColorStop(0.82, rgbaColor(color, Math.min(0.20, power * 0.10)));
          grad.addColorStop(1, rgbaColor(color, 0));
        }

        gCtx.fillStyle = grad;
        gCtx.fillRect(-radius, -radius, radius * 2, radius * 2);
        gCtx.restore();
      }

      // Luminous inner core & soft ribbons inside the plasma buffer.
      gCtx.globalCompositeOperation = "lighter";
      if (!reduced && (openEase > 0.06 || beatEnergy > 0.04)) {
        const ribbonStrength = (0.14 + 0.22 * openEase + 0.28 * beatEnergy + 0.10 * mid) * wallpaperFactor;
        const ribbonCount = mobile ? 2 : 3;
        for (let rIdx = 0; rIdx < ribbonCount; rIdx += 1) {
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
      const coreRadius = scale * (0.48 + 0.05 * beatEnergy + 0.08 * bloom);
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
      if (mobile) {
        const corePeak = Math.min(0.45, coreAlpha * 0.72);
        coreGrad.addColorStop(0, rgbaColor(coreTone, corePeak));
        coreGrad.addColorStop(0.42, rgbaColor(palette[2], corePeak * 0.50));
        coreGrad.addColorStop(0.75, rgbaColor(palette[0], corePeak * 0.15));
        coreGrad.addColorStop(1, rgbaColor(palette[0], 0));
      } else {
        coreGrad.addColorStop(0, rgbaColor(coreTone, Math.min(0.90, coreAlpha)));
        coreGrad.addColorStop(0.45, rgbaColor(palette[2], Math.min(0.68, coreAlpha * 0.56)));
        coreGrad.addColorStop(1, rgbaColor(palette[0], 0));
      }
      gCtx.fillStyle = coreGrad;
      gCtx.fillRect(-coreRadius, -coreRadius, coreRadius * 2, coreRadius * 2);
      gCtx.restore();
    }

    // Composite blurred plasma buffer onto main canvas (smooth radial gradients + bilinear upscale on mobile).
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    if (ctx.filter && ctx.filter !== "none") ctx.filter = "none";
    ctx.clearRect(0, 0, width, height);
    if (glow.canvas) {
      ctx.save();
      if (!mobile) {
        ctx.filter = "blur(22px) saturate(1.16)";
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(glow.canvas, 0, 0, width, height);
      ctx.restore();
    }

    // --- Pass 2: Volumetric translucent liquid membranes with gradient rim light ---
    const unit = Math.min(width, height) * unitScale;
    ctx.setTransform(unit, 0, 0, unit, width * 0.5, height * centerYNorm);

    const wobbleDepth = (0.28 + 0.72 * openEase) * (1 + 0.36 * mid + 0.46 * beatEnergy);
    const membraneCount = mobile ? Math.min(2, WAVE_LIQUID_MEMBRANES.length) : WAVE_LIQUID_MEMBRANES.length;
    const contourSteps = mobile ? 42 : 96;

    for (let m = 0; m < membraneCount; m += 1) {
      const mem = WAVE_LIQUID_MEMBRANES[m];
      const dx = mem.driftAx * orbitSpread * Math.sin(t * mem.driftWx + mem.driftPhase);
      const dy = mem.driftAy * orbitSpread * Math.cos(t * mem.driftWy + mem.driftPhase * 0.7);
      const memRadius = mem.radius * scale * (1 + 0.025 * beatEnergy);
      const rot = spin * mem.rotRate + 0.25 * Math.sin(t * 0.42 + m * 1.5);

      const baseTone = palette[mem.colorIdx % 4];
      const rimTone = palette[mem.rimIdx % 4];
      const highlightTone = mixRgbTuple(rimTone, [255, 248, 240], 0.36 + 0.16 * treble);
      const midRimTone = mixRgbTuple(baseTone, rimTone, 0.55);

      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(rot);

      traceClosedHarmonicContour(ctx, memRadius, mem.harmonics, t, wobbleDepth, contourSteps);

      // Translucent volumetric interior with Fresnel-like edge brightening.
      ctx.globalCompositeOperation = "screen";
      const fillAlpha = (mem.fillAlpha * (0.48 + 0.52 * openEase) + 0.16 * beatEnergy) * wallpaperFactor;
      const bodyGrad = ctx.createRadialGradient(
        -memRadius * 0.28, -memRadius * 0.28, memRadius * 0.05,
        0, 0, memRadius * 1.18,
      );
      bodyGrad.addColorStop(0, rgbaColor(highlightTone, Math.min(0.32, fillAlpha * 0.85)));
      bodyGrad.addColorStop(0.54, rgbaColor(baseTone, Math.min(0.18, fillAlpha * 0.36)));
      bodyGrad.addColorStop(0.84, rgbaColor(baseTone, Math.min(0.36, fillAlpha * 0.92)));
      bodyGrad.addColorStop(1, rgbaColor(rimTone, Math.min(0.45, fillAlpha * 1.35)));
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

      if (!mobile) {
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
      } else {
        // Lightweight dual-stroke rim halo avoids filter/shadowBlur overhead on mobile WebView GPUs.
        ctx.strokeStyle = rimGrad;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = mem.rimWidth * 2.8 * (1 + 0.32 * beatEnergy);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.lineWidth = mem.rimWidth * (1 + 0.25 * beatEnergy);
        ctx.stroke();
      }

      ctx.restore();
    }

    if (!mobile && ctx.filter && ctx.filter !== "none") {
      ctx.filter = "none";
    }
  }

  releaseJellyfishResources() {
    this.jellyfishParticles = null;
    if (this.jellyfishSprites) {
      for (let i = 0; i < this.jellyfishSprites.length; i += 1) {
        const sprite = this.jellyfishSprites[i];
        if (sprite) {
          sprite.width = 0;
          sprite.height = 0;
        }
      }
      this.jellyfishSprites = null;
    }
    this.jellyfishSpriteKey = "";
    this.jellyfishCos = null;
    this.jellyfishSin = null;
    this.jellyfishMeshX = null;
    this.jellyfishMeshY = null;
    this.jellyfishWingX = null;
    this.jellyfishWingY = null;
    this.jellyfishCrests = null;
    this.jellyfishCrestTone = null;
    this.jellyfishCrestCount = 0;
    this.jellyfishMeshConfig = "";
    if (this.jellyfishGlowCanvas) {
      this.jellyfishGlowCanvas.width = 0;
      this.jellyfishGlowCanvas.height = 0;
      this.jellyfishGlowCanvas = null;
      this.jellyfishGlowCtx = null;
    }
    if (this.glowCanvas) {
      this.glowCanvas.width = 0;
      this.glowCanvas.height = 0;
      this.glowCanvas = null;
      this.glowCtx = null;
    }
  }

  destroy() {
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.lastFrame = 0;
    this.resizeObserver?.disconnect();
    this.releaseJellyfishResources();
    this.hardwareRenderer?.destroy?.();
    this.hardwareRenderer = null;
    this.gpu = null;
  }

  ensureJellyfishGlowBuffer(width, height) {
    // Dedicated 1/5 offscreen buffer for soft filled nebula fog.
    const scale = 0.2;
    const targetW = Math.max(72, Math.min(440, Math.round(width * scale)));
    const targetH = Math.max(56, Math.min(320, Math.round(height * scale)));
    if (!this.jellyfishGlowCanvas) {
      this.jellyfishGlowCanvas = document.createElement("canvas");
      this.jellyfishGlowCtx = this.jellyfishGlowCanvas.getContext("2d", { alpha: true });
    }
    if (this.jellyfishGlowCanvas.width !== targetW || this.jellyfishGlowCanvas.height !== targetH) {
      this.jellyfishGlowCanvas.width = targetW;
      this.jellyfishGlowCanvas.height = targetH;
    }
    return {
      canvas: this.jellyfishGlowCanvas,
      ctx: this.jellyfishGlowCtx,
      width: targetW,
      height: targetH,
    };
  }

  deriveJellyfishLayerPalette(palette) {
    const c0 = palette[0];
    const c1 = palette[1];
    const c2 = palette[2];
    const c3 = palette[3];
    const [h0, s0, l0] = rgbToHslTuple(c0[0], c0[1], c0[2]);
    const [h1, s1, l1] = rgbToHslTuple(c1[0], c1[1], c1[2]);
    const [h2, s2, l2] = rgbToHslTuple(c2[0], c2[1], c2[2]);
    const [h3, s3, l3] = rgbToHslTuple(c3[0], c3[1], c3[2]);

    if (Math.max(s0, s1, s2, s3) < 0.08) {
      const a = Math.round(clamp01(0.78 + (l0 + l1) * 0.08) * 255);
      const b = Math.round(clamp01(0.62 + l2 * 0.16) * 255);
      const c = Math.round(clamp01(0.88 + l3 * 0.10) * 255);
      const d = Math.round(clamp01(0.48 + l0 * 0.14) * 255);
      return {
        deepHalo: [d, d, d],
        famA: [a, a, a],
        famB: [b, b, b],
        famC: [c, c, c],
        hotA: [255, 255, 255],
        hotB: [242, 242, 242],
        hotC: [255, 255, 255],
        goldSpark: [255, 255, 255],
      };
    }

    const hueDist = (a, b) => {
      const d = Math.abs(a - b) % 360;
      return d > 180 ? 360 - d : d;
    };

    // Smoothly enhance separation & luminosity if a track cover yields muted/monochrome colors,
    // without snapping or overriding vibrant/default idle palettes.
    const spread12 = Math.min(hueDist(h0, h2), hueDist(h1, h2));
    const spread13 = Math.min(hueDist(h0, h3), hueDist(h1, h3), hueDist(h2, h3));
    const monoB = clamp01((26 - spread12) / 26);
    const monoC = clamp01((32 - spread13) / 32);

    const famA = hslToRgbTuple(
      h1 * 0.68 + h0 * 0.32,
      Math.max(0.72, Math.min(0.95, Math.max(s0, s1) * 1.15)),
      clamp01(0.49 + ((l0 + l1) * 0.5 - 0.5) * 0.28),
    );
    const famB = hslToRgbTuple(
      h2 + 34 * monoB,
      Math.max(0.74, Math.min(0.96, s2 * 1.18 + 0.08 * monoB)),
      clamp01(0.51 + (l2 - 0.5) * 0.26),
    );
    const famCRaw = hslToRgbTuple(
      h3 - 42 * monoC,
      Math.max(0.72, Math.min(0.96, s3 * 1.14 + 0.10 * monoC)),
      clamp01(0.60 + (l3 - 0.5) * 0.24),
    );
    const famC = mixRgbTuple(famCRaw, mixRgbTuple(famA, [255, 252, 214], 0.35), 0.14);
    const deepHalo = hslToRgbTuple(
      h0,
      Math.max(0.66, Math.min(0.92, s0 * 1.12)),
      clamp01(0.42 + (l0 - 0.5) * 0.20),
    );

    const hotA = mixRgbTuple(famA, [250, 255, 252], 0.56);
    const hotB = mixRgbTuple(famB, [244, 255, 255], 0.58);
    const hotC = mixRgbTuple(famC, [255, 253, 238], 0.64);
    const goldSpark = mixRgbTuple(famC, [255, 252, 228], 0.52);

    return { deepHalo, famA, famB, famC, hotA, hotB, hotC, goldSpark };
  }

  ensureJellyfishBuffers(steps, totalContours, wingSteps, wingLines, particleCount) {
    const configKey = `${steps}|${totalContours}|${wingSteps}|${wingLines}`;
    if (this.jellyfishMeshConfig !== configKey) {
      this.jellyfishMeshConfig = configKey;
      this.jellyfishCos = new Float32Array(steps);
      this.jellyfishSin = new Float32Array(steps);
      const stepAngle = (Math.PI * 2) / steps;
      for (let i = 0; i < steps; i += 1) {
        const a = i * stepAngle;
        this.jellyfishCos[i] = Math.cos(a);
        this.jellyfishSin[i] = Math.sin(a);
      }
      this.jellyfishMeshX = new Float32Array(totalContours * steps);
      this.jellyfishMeshY = new Float32Array(totalContours * steps);
      this.jellyfishWingX = new Float32Array(2 * wingLines * wingSteps);
      this.jellyfishWingY = new Float32Array(2 * wingLines * wingSteps);
    }

    const totalCrestSlots = 192;
    if (!this.jellyfishCrests || this.jellyfishCrests.length !== totalCrestSlots * 5) {
      this.jellyfishCrests = new Float32Array(totalCrestSlots * 5); // nx, ny, dx, dy, prominence
      this.jellyfishCrestTone = new Uint8Array(totalCrestSlots);
    }

    if (!this.jellyfishParticles || this.jellyfishParticles.count !== particleCount) {
      const slot = new Uint16Array(particleCount);
      const jTang = new Float32Array(particleCount);
      const jNorm = new Float32Array(particleCount);
      const maxDrift = new Float32Array(particleCount);
      const phase = new Float32Array(particleCount);
      const speed = new Float32Array(particleCount);
      const size = new Float32Array(particleCount);
      const life = new Float32Array(particleCount);
      const tone = new Uint8Array(particleCount);

      for (let i = 0; i < particleCount; i += 1) {
        slot[i] = (i * 37) % totalCrestSlots;
        jTang[i] = (((i * 0.754877) % 1) - 0.5) * 24; // +-12px tangential scatter
        jNorm[i] = (((i * 0.465571) % 1) - 0.5) * 32; // +-16px radial scatter around outer folds
        maxDrift[i] = 12 + ((i * 0.618034) % 1) * 10; // 12-22px gentle outward drift
        size[i] = 0.6 + ((i * 0.573) % 1.0); // 0.6-1.6px crisp dust radius
        speed[i] = 0.24 + ((i * 0.417) % 0.30);
        const rTone = (i * 0.2718) % 1;
        tone[i] = rTone < 0.35 ? 0 : (rTone < 0.68 ? 1 : (rTone < 0.88 ? 2 : 3));
        life[i] = (i * 0.7319) % 1;
        phase[i] = ((i * 0.5287) % 1) * Math.PI * 2;
      }

      this.jellyfishParticles = {
        count: particleCount,
        slot,
        jTang,
        jNorm,
        maxDrift,
        phase,
        speed,
        size,
        life,
        tone,
      };
    }
  }

  ensureJellyfishSprites(c0, c1, c2, c3) {
    const colors = [c0, c1, c2, c3];
    const key = colors.map((c) => `${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])}`).join("|");
    if (this.jellyfishSprites && this.jellyfishSpriteKey === key) {
      return this.jellyfishSprites;
    }
    this.jellyfishSpriteKey = key;
    if (!this.jellyfishSprites) {
      this.jellyfishSprites = new Array(4);
    }
    const dim = 16;
    const half = dim * 0.5;
    for (let i = 0; i < 4; i += 1) {
      let sprite = this.jellyfishSprites[i];
      if (!sprite) {
        sprite = document.createElement("canvas");
        sprite.width = dim;
        sprite.height = dim;
        this.jellyfishSprites[i] = sprite;
      }
      const sCtx = sprite.getContext("2d");
      sCtx.clearRect(0, 0, dim, dim);
      const col = colors[i];
      const hotCore = mixRgbTuple(col, [255, 255, 252], i === 3 ? 0.72 : 0.62);
      const grad = sCtx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, "rgba(255,255,252,1)");
      grad.addColorStop(0.24, rgbaColor(hotCore, 0.94));
      grad.addColorStop(0.46, rgbaColor(col, 0.42));
      grad.addColorStop(0.76, rgbaColor(col, 0.08));
      grad.addColorStop(1, rgbaColor(col, 0));
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, dim, dim);
    }
    return this.jellyfishSprites;
  }

  traceSmoothClosedMesh(targetCtx, xs, ys, offset, count) {
    const firstMidX = (xs[offset + count - 1] + xs[offset]) * 0.5;
    const firstMidY = (ys[offset + count - 1] + ys[offset]) * 0.5;
    targetCtx.beginPath();
    targetCtx.moveTo(firstMidX, firstMidY);
    for (let s = 0; s < count; s += 1) {
      const cur = offset + s;
      const next = offset + ((s + 1) % count);
      targetCtx.quadraticCurveTo(
        xs[cur],
        ys[cur],
        (xs[cur] + xs[next]) * 0.5,
        (ys[cur] + ys[next]) * 0.5,
      );
    }
    targetCtx.closePath();
  }

  traceSmoothOpenWing(targetCtx, xs, ys, offset, count) {
    targetCtx.beginPath();
    let prevX = xs[offset];
    let prevY = ys[offset];
    targetCtx.moveTo(prevX, prevY);
    for (let s = 1; s < count; s += 1) {
      const x = xs[offset + s];
      const y = ys[offset + s];
      targetCtx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
      prevX = x;
      prevY = y;
    }
    targetCtx.lineTo(prevX, prevY);
  }

  paintNeonJellyfish(width, height, dprScale = 1) {
    const { ctx, palette, reduced } = this;
    const mobile = this.isMobileMode();
    const t = reduced ? 0 : this.time;
    const spin = reduced ? 0 : this.spin;
    const dt = reduced || !this.advanceJellyfishParticles ? 0 : Math.min(0.05, Math.max(0.004, this.lastDt || 0.016));
    const open = clamp01(this.open);
    const openEase = open * open * (3 - 2 * open);
    const bassEnergy = Math.max(0, this.pulse * 0.55 + Math.max(0, this.pulseSpring) * 0.50);
    const bloom = Math.max(0, this.playBloom);
    const mid = this.mid;
    const treble = this.treble;
    const wallpaperFactor = this.wallpaper ? 0.78 : 1;

    const layers = this.deriveJellyfishLayerPalette(palette);
    const { deepHalo, famA, famB, famC, hotA, hotB, hotC, goldSpark } = layers;

    const isMobilePortrait = !this.desktop && width < height;
    const cx = width * 0.5 + (reduced ? 0 : Math.sin(t * 0.31) * width * 0.004);
    const cy = height * (isMobilePortrait ? 0.38 : 0.50) + (reduced ? 0 : Math.cos(t * 0.27) * height * 0.004);
    const minDim = Math.min(width, height);
    const baseRadius = minDim * 0.22;
    const maxOuterR = minDim * 0.34;
    const breath = reduced ? 1 : (1 + 0.024 * Math.sin(t * 0.72) + 0.010 * Math.cos(t * 1.18));
    const ringR = Math.min(
      maxOuterR * 0.88,
      baseRadius * breath * (1 + 0.075 * bassEnergy + 0.038 * openEase + 0.042 * bloom),
    );
    const lineScale = Math.max(1, dprScale);

    const steps = mobile ? 96 : 128;
    const mainContours = mobile ? 16 : 20;
    const veilContours = mobile ? 5 : 6;
    const totalContours = mainContours + veilContours;
    const wingSteps = mobile ? 28 : 40;
    const wingLines = mobile ? 10 : 12;
    const particleCount = mobile ? 420 : 750;
    this.ensureJellyfishBuffers(steps, totalContours, wingSteps, wingLines, particleCount);

    const cosTab = this.jellyfishCos;
    const sinTab = this.jellyfishSin;
    const meshX = this.jellyfishMeshX;
    const meshY = this.jellyfishMeshY;
    const wingX = this.jellyfishWingX;
    const wingY = this.jellyfishWingY;
    const crests = this.jellyfishCrests;
    const crestTone = this.jellyfishCrestTone;

    const scaleX = isMobilePortrait ? 1.02 : 1.15;
    const scaleY = 0.96;
    const stepAngle = (Math.PI * 2) / steps;
    const deformAmp = 0.135 + 0.045 * Math.min(1, mid + 0.35 * bassEnergy); // 12-18% organic deformation
    const floorR = ringR * 0.52;
    const floorSoft = ringR * 0.08;

    // --- Stage 1: Unified organic wave field (main nested contours + delicate outer veil) ---
    const rotAngle = spin * 0.10;
    const rotCos = Math.cos(rotAngle);
    const rotSin = Math.sin(rotAngle);

    const p2 = t * 0.34 + 0.4;
    const p3 = -t * 0.42 + 1.8;
    const p4 = t * 0.52 + 3.1;
    const p5 = -t * 0.64 + 0.9;

    const sampleStride = Math.max(1, Math.floor(steps / 48));
    let crestCursor = 0;

    for (let c = 0; c < totalContours; c += 1) {
      const isVeil = c >= mainContours;
      const u = isVeil
        ? (c - mainContours) / Math.max(1, veilContours - 1)
        : c / Math.max(1, mainContours - 1);
      const phaseShift = isVeil ? (0.42 + u * 0.28) : (u * 0.48);
      const baseLayerR = isVeil
        ? ringR * (0.94 + u * 0.26)
        : ringR * (0.56 + u * 0.58);
      const lineOffset = c * steps;
      const captureCrests = !isVeil && c >= mainContours - 4;

      for (let s = 0; s < steps; s += 1) {
        const theta = s * stepAngle;
        const th = theta + phaseShift;
        const wave = 0.38 * Math.sin(2 * th + p2)
          + 0.30 * Math.cos(3 * th + p3)
          + 0.18 * Math.sin(4 * th + p4)
          + 0.14 * Math.cos(5 * th + p5);

        const rRaw = baseLayerR * (1 + deformAmp * wave);
        const dFloor = rRaw - floorR;
        const rFloored = floorR + 0.5 * (dFloor + Math.sqrt(dFloor * dFloor + floorSoft * floorSoft));
        const rSafe = Math.min(maxOuterR, rFloored);

        const lx = cosTab[s] * rSafe * scaleX;
        const ly = sinTab[s] * rSafe * scaleY;
        const px = cx + lx * rotCos - ly * rotSin;
        const py = cy + lx * rotSin + ly * rotCos;
        meshX[lineOffset + s] = px;
        meshY[lineOffset + s] = py;

        if (captureCrests && (s % sampleStride === 0) && crestCursor < 192) {
          const cBase = crestCursor * 5;
          const dx = px - cx;
          const dy = py - cy;
          const dist = Math.hypot(dx, dy) || 1;
          const prom = clamp01((rSafe / Math.max(1, ringR) - 0.88) / 0.36);
          crests[cBase] = dx;
          crests[cBase + 1] = dy;
          crests[cBase + 2] = dx / dist;
          crests[cBase + 3] = dy / dist;
          crests[cBase + 4] = prom;
          crestTone[crestCursor] = (c + s) % 3;
          crestCursor += 1;
        }
      }
    }
    this.jellyfishCrestCount = crestCursor;

    // --- Stage 2: Weightless horizontal side wings (10-14 thin threads, Gaussian fade) ---
    const halfW = width * 0.5;
    const wingInnerX = Math.min(halfW * 0.48, ringR * 0.62);
    const wingOuterX = halfW * 0.90;
    const wingSpanX = Math.max(ringR * 0.20, wingOuterX - wingInnerX);
    const wingAmp = ringR * (0.14 + 0.10 * mid + 0.04 * bassEnergy);

    for (let sideIdx = 0; sideIdx < 2; sideIdx += 1) {
      const side = sideIdx === 0 ? -1 : 1;
      const sideBase = sideIdx * wingLines * wingSteps;

      for (let k = 0; k < wingLines; k += 1) {
        const v = wingLines > 1 ? (k / (wingLines - 1) - 0.5) : 0; // -0.5 .. 0.5
        const lineOffset = sideBase + k * wingSteps;

        for (let s = 0; s < wingSteps; s += 1) {
          const frac = s / (wingSteps - 1);
          const x = cx + side * (wingInnerX + frac * wingSpanX);
          const gauss = Math.exp(-frac * frac * 3.8);
          const env = Math.sin(Math.min(1, frac * 3.2) * Math.PI * 0.5) * gauss;
          const fShifted = frac + v * 0.035;
          const waveY = Math.sin(fShifted * 7.6 - t * 1.25 + sideIdx * 0.7)
            + 0.35 * Math.cos(fShifted * 12.2 + t * 0.85 - sideIdx * 0.4);
          const spreadY = v * ringR * 0.22 * env;
          const y = cy + wingAmp * env * waveY + spreadY;
          wingX[lineOffset + s] = x;
          wingY[lineOffset + s] = y;
        }
      }
    }

    // --- Stage 3: Volumetric nebula fog (5-7 filled deformed layers in 1/5 offscreen buffer) ---
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (ctx.filter && ctx.filter !== "none") ctx.filter = "none";
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);

    const glow = this.ensureJellyfishGlowBuffer(width, height);
    const gCtx = glow.ctx;
    if (gCtx) {
      const gw = glow.width;
      const gh = glow.height;
      const sx = gw / width;
      const sy = gh / height;

      gCtx.setTransform(1, 0, 0, 1, 0, 0);
      gCtx.globalCompositeOperation = "source-over";
      gCtx.clearRect(0, 0, gw, gh);
      gCtx.setTransform(sx, 0, 0, sy, 0, 0);
      if (gCtx.filter !== undefined) {
        gCtx.filter = "blur(8px)";
      }
      gCtx.globalCompositeOperation = "screen";

      const fogLayers = 6;
      const fogColors = [deepHalo, famA, famB, famC, famA, famB];
      const fogBoost = (0.85 + 0.22 * openEase + 0.24 * bassEnergy) * wallpaperFactor;

      for (let fl = 0; fl < fogLayers; fl += 1) {
        const contourIdx = Math.min(
          totalContours - 1,
          Math.round((fl / (fogLayers - 1)) * (totalContours - 1)),
        );
        const col = fogColors[fl];
        const fogR = maxOuterR * (0.82 + fl * 0.05);
        const grad = gCtx.createRadialGradient(cx, cy, ringR * 0.24, cx, cy, fogR);
        const peakAlpha = (0.065 + 0.045 * (1 - Math.abs(fl / (fogLayers - 1) - 0.5) * 2)) * fogBoost;
        grad.addColorStop(0, rgbaColor(col, 0));
        grad.addColorStop(0.55, rgbaColor(col, peakAlpha));
        grad.addColorStop(0.82, rgbaColor(col, peakAlpha * 0.65));
        grad.addColorStop(1, rgbaColor(col, 0));

        this.traceSmoothClosedMesh(gCtx, meshX, meshY, contourIdx * steps, steps);
        gCtx.fillStyle = grad;
        gCtx.fill();
      }

      if (gCtx.filter && gCtx.filter !== "none") {
        gCtx.filter = "none";
      }

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(glow.canvas, 0, 0, width, height);
      ctx.restore();
    }

    // --- Stage 4: Weightless side wing threads (no glow stroke behind wings) ---
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    for (let sideIdx = 0; sideIdx < 2; sideIdx += 1) {
      const sideBase = sideIdx * wingLines * wingSteps;
      for (let k = 0; k < wingLines; k += 1) {
        const fracK = k / Math.max(1, wingLines - 1);
        const centerWeight = 1 - Math.abs(fracK - 0.5) * 2;
        const col = fracK < 0.5
          ? mixRgbTuple(famA, famB, fracK * 2)
          : mixRgbTuple(famB, famC, (fracK - 0.5) * 2);
        const alpha = (0.055 + 0.095 * centerWeight) * (0.80 + 0.20 * openEase) * wallpaperFactor;

        const x0 = cx + (sideIdx === 0 ? -wingInnerX : wingInnerX);
        const x1 = cx + (sideIdx === 0 ? -wingOuterX : wingOuterX);
        const wingGrad = ctx.createLinearGradient(x0, cy, x1, cy);
        wingGrad.addColorStop(0, rgbaColor(col, 0));
        wingGrad.addColorStop(0.22, rgbaColor(col, alpha));
        wingGrad.addColorStop(0.55, rgbaColor(col, alpha * 0.65));
        wingGrad.addColorStop(0.85, rgbaColor(col, alpha * 0.14));
        wingGrad.addColorStop(1, rgbaColor(col, 0));

        this.traceSmoothOpenWing(ctx, wingX, wingY, sideBase + k * wingSteps, wingSteps);
        ctx.strokeStyle = wingGrad;
        ctx.lineWidth = (0.55 + 0.25 * centerWeight) * lineScale;
        ctx.stroke();
      }
    }
    ctx.restore();

    // --- Stage 5: Delicate silk contours (16-22 main + soft outer veil, screen blend) ---
    const lineBoost = (0.82 + 0.20 * openEase + 0.22 * bassEnergy) * wallpaperFactor;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    for (let c = 0; c < totalContours; c += 1) {
      const isVeil = c >= mainContours;
      const u = isVeil
        ? (c - mainContours) / Math.max(1, veilContours - 1)
        : c / Math.max(1, mainContours - 1);

      let col;
      let alpha;
      let lw;
      if (isVeil) {
        col = mixRgbTuple(famB, famC, u * 0.65);
        alpha = (0.05 + 0.08 * (1 - u)) * lineBoost;
        lw = 0.55 * lineScale;
      } else {
        col = u < 0.45
          ? mixRgbTuple(famA, famB, u / 0.45)
          : mixRgbTuple(famB, famC, (u - 0.45) / 0.55);
        const isOuterCrest = c >= mainContours - 3;
        alpha = isOuterCrest
          ? Math.min(0.38, (0.24 + 0.12 * u) * lineBoost)
          : Math.min(0.24, (0.08 + 0.15 * u) * lineBoost);
        lw = (0.55 + 0.35 * u) * lineScale;
      }

      this.traceSmoothClosedMesh(ctx, meshX, meshY, c * steps, steps);
      ctx.strokeStyle = rgbaColor(col, alpha);
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.restore();

    // Soft radial center vignette so "Моя волна" & "Настроить" stay calm and legible.
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    const calmR = ringR * 0.46;
    const calmMask = ctx.createRadialGradient(cx, cy, 0, cx, cy, calmR);
    calmMask.addColorStop(0, "rgba(0,0,0,0.48)");
    calmMask.addColorStop(0.60, "rgba(0,0,0,0.18)");
    calmMask.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = calmMask;
    ctx.beginPath();
    ctx.arc(cx, cy, calmR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // --- Stage 6: 650-850 crisp micro-dust sparkles along the 3-4 outer folds ---
    const sprites = this.ensureJellyfishSprites(hotA, hotB, hotC, goldSpark);
    const pool = this.jellyfishParticles;
    const driftRate = 0.48 + 1.15 * treble + 0.38 * bassEnergy;
    const sparkGain = (0.68 + 0.22 * openEase + 0.35 * treble + 0.15 * bassEnergy) * wallpaperFactor;
    const activeCrests = Math.max(1, crestCursor);

    ctx.save();
    ctx.globalCompositeOperation = "screen";

    for (let i = 0; i < pool.count; i += 1) {
      let life = pool.life[i];
      if (dt > 0) {
        life += dt * pool.speed[i] * driftRate;
        if (life >= 1) {
          life -= 1;
          pool.slot[i] = (pool.slot[i] + 5) % activeCrests;
        }
        pool.life[i] = life;
      }

      const slotIdx = pool.slot[i] % activeCrests;
      const cBase = slotIdx * 5;
      const ancX = crests[cBase];
      const ancY = crests[cBase + 1];
      const nDirX = crests[cBase + 2];
      const nDirY = crests[cBase + 3];
      const prom = crests[cBase + 4];
      const tDirX = -nDirY;
      const tDirY = nDirX;

      const outward = (pool.jNorm[i] + life * pool.maxDrift[i]) * lineScale;
      const tangShift = pool.jTang[i] * lineScale;
      const px = cx + ancX + nDirX * outward + tDirX * tangShift;
      const py = cy + ancY + nDirY * outward + tDirY * tangShift;

      if (px < -8 || px > width + 8 || py < -8 || py > height + 8) continue;

      const centerGuard = clamp01((Math.hypot(px - cx, py - cy) - ringR * 0.44) / Math.max(1, ringR * 0.16));
      if (centerGuard <= 0.02) continue;

      const riseFade = Math.min(1, life / 0.16);
      const tailFade = Math.min(1, Math.pow(Math.max(0, 1 - life), 0.78) / 0.50);
      const twinkle = 0.52 + 0.48 * Math.sin(t * (2.2 + pool.speed[i] * 4.5) + pool.phase[i]);
      const crestWeight = 0.35 + 0.75 * prom;
      const alpha = Math.min(0.92, riseFade * tailFade * twinkle * crestWeight * sparkGain * centerGuard);
      if (alpha <= 0.025) continue;

      const drawR = pool.size[i] * (1.85 + 0.30 * treble) * lineScale;
      const toneIdx = pool.tone[i] === 3 ? 3 : crestTone[slotIdx];
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprites[toneIdx], px - drawR, py - drawR, drawR * 2, drawR * 2);
    }
    ctx.restore();
  }
}
