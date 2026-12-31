/* A procedural light field rendered in the Wave canvas's device pixels. */
const WAVE_FIELD_VERTEX = [
  "attribute vec2 a_position;",
  "void main() { gl_Position = vec4(a_position, 0.0, 1.0); }",
].join("\n");

const WAVE_FIELD_FRAGMENT = [
  "precision highp float;",
  "uniform vec2 u_size;",
  "uniform vec2 u_offset;",
  "uniform vec4 u_motion;",
  "uniform vec3 u_detail;",
  "uniform vec3 u_palette[4];",
  "uniform float u_wallpaper;",
  "",
  "float lobe(vec2 p, vec2 center, vec2 stretch, float falloff) {",
  "  vec2 q = (p - center) * stretch;",
  "  return exp(-dot(q, q) * falloff);",
  "}",
  "",
  "void main() {",
  "  float time = u_motion.x;",
  "  float spin = u_motion.y;",
  "  float energy = u_motion.z;",
  "  float beat = u_motion.w;",
  "  float mid = u_detail.x;",
  "  float treble = u_detail.y;",
  "  float bounce = u_detail.z;",
  "  float aspect = u_size.x / max(u_size.y, 1.0);",
  "  vec2 screen = gl_FragCoord.xy / u_size * 2.0 - 1.0;",
  "  screen -= u_offset;",
  "  float narrowScale = aspect < 1.0 ? max(1.0, 0.96 / max(aspect, 0.42)) : max(1.0, 1.32 / aspect);",
  "  vec2 p = vec2(screen.x * min(aspect, 2.5), -screen.y) * narrowScale;",
  "",
  "  float spread = 0.80 + 0.30 * energy + 0.045 * beat + 0.025 * bounce + 0.031 * sin(time * 0.80);",
  "  vec2 q = p / spread;",
  "  float twist = spin * 1.5;",
  "  float flow = 0.20 + mid * 0.16;",
  "  q += flow * vec2(sin(q.y * 3.2 - twist), sin(q.x * 2.9 + twist * 0.73));",
  "  q += 0.095 * vec2(sin(q.y * 5.2 + q.x * 1.7 + time * 0.55),",
  "    sin(q.x * 4.7 - q.y * 1.35 - time * 0.45));",
  "",
  "  float upperOffset = 0.20 * sin(time * 0.49 + 0.35);",
  "  float lowerOffset = 0.23 * sin(time * 0.38 + 1.6);",
  "  float core = lobe(q, vec2(-0.02, 0.0), vec2(0.94, 1.20), 1.33);",
  "  float upper = lobe(q, vec2(0.35 + upperOffset, -0.43), vec2(0.94, 1.06), 3.8);",
  "  float lower = lobe(q, vec2(-0.42 + lowerOffset, 0.37), vec2(0.84, 1.08), 3.7);",
  "  float right = lobe(q, vec2(0.50, 0.25 + 0.10 * sin(time * 0.68)), vec2(1.0, 1.04), 4.4);",
  "  float hollow = lobe(q, vec2(-0.24, -0.26 + upperOffset * 0.7), vec2(1.18, 1.0), 9.8);",
  "  float hollow2 = lobe(q, vec2(0.26 + lowerOffset * 0.68, 0.18), vec2(1.0, 1.1), 8.2);",
  "  float density = core * 0.77 + upper * 0.62 + lower * 0.54 + right * 0.30 - hollow * 0.34 - hollow2 * 0.26;",
  "",
  "  float pigmentFlow = sin(q.x * 2.7 + q.y * 3.1 + twist * 0.90 + upper * 1.4);",
  "  float dye = smoothstep(-0.64, 0.76, pigmentFlow);",
  "  float palMax = max(max(u_palette[0].r, max(u_palette[0].g, u_palette[0].b)),",
  "                     max(u_palette[2].r, max(u_palette[2].g, u_palette[2].b)));",
  "  float palMin = min(min(u_palette[0].r, min(u_palette[0].g, u_palette[0].b)),",
  "                     min(u_palette[2].r, min(u_palette[2].g, u_palette[2].b)));",
  "  float palChroma = smoothstep(0.04, 0.16, palMax - palMin);",
  "  vec3 coreColor = mix(u_palette[0], u_palette[2], 0.18 + dye * 0.56);",
  "  float luma2 = dot(u_palette[2], vec3(0.2126, 0.7152, 0.0722));",
  "  vec3 tintedDeep = mix(vec3(0.12, 0.065, 0.27), u_palette[2] * 0.57, 0.59);",
  "  vec3 monoDeep = vec3(luma2 * 0.36);",
  "  vec3 deepColor = mix(monoDeep, tintedDeep, palChroma);",
  "  float deepFold = smoothstep(-0.15, 0.90, sin(q.x * 3.2 - q.y * 2.85 - twist + 1.4));",
  "  coreColor = mix(coreColor, deepColor, deepFold * 0.57);",
  "  vec3 edgeColor = mix(u_palette[1], u_palette[3], 0.33 + lower * 0.12);",
  "  float outer = smoothstep(0.045, 0.58, density);",
  "  float inside = smoothstep(0.30, 0.84, density);",
  "  vec3 base = mix(vec3(0.035), vec3(0.041, 0.029, 0.049), palChroma);",
  "  vec3 color = base;",
  "  float kick = max(0.0, beat + 0.38 * max(0.0, bounce));",
  "  color += mix(u_palette[2], coreColor, 0.48) * lobe(p, vec2(0.19, 0.0), vec2(0.61, 0.90), 1.05)",
  "    * (0.09 + 0.09 * energy + 0.06 * kick);",
  "  color += mix(edgeColor, coreColor, inside) * outer * (0.58 + 0.27 * energy);",
  "  color += coreColor * inside * (0.13 + kick * 0.16);",
  "",
  "  float curl = sin(q.x * 3.3 - q.y * 3.7 + twist * 0.66);",
  "  float seamDistance = density - (0.41 + 0.095 * curl);",
  "  float softSeam = exp(-seamDistance * seamDistance * 116.0);",
  "  float seam = exp(-seamDistance * seamDistance * (530.0 - 180.0 * mid));",
  "  float seamGate = smoothstep(-0.82, 0.55, sin(q.x * 4.4 + q.y * 3.25 + twist));",
  "  float shimmer = 0.89 + treble * 0.11 * sin(18.0 * q.x + 7.0 * q.y + time * 4.4);",
  "  vec3 seamColor = mix(edgeColor, mix(vec3(1.0), vec3(1.0, 0.94, 0.93), palChroma), 0.18 + treble * 0.11);",
  "  color += edgeColor * softSeam * (0.09 + energy * 0.08);",
  "  color += seamColor * seam * (0.12 + kick * 0.22) * seamGate * shimmer;",
  "",
  "  if (kick > 0.012) {",
  "    float radius = length(p);",
  "    float angle = atan(p.y, p.x) + 0.12 * radius + twist * 0.24;",
  "    float rays = 0.68 * cos(angle * 5.0 + 0.76) + 0.32 * sin(angle * 8.0 - 1.25);",
  "    float rayMask = smoothstep(0.55, 0.96, rays) * smoothstep(0.26, 0.72, radius) * (1.0 - smoothstep(0.70, 2.25, radius));",
  "    color += mix(coreColor, edgeColor, smoothstep(0.45, 0.88, rays)) * rayMask * kick * 0.38;",
  "  }",
  "",
  "  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;",
  "  if (u_wallpaper > 0.5) {",
  "    vec3 glow = max(color - base, vec3(0.0));",
  "    float opacity = clamp(max(glow.r, max(glow.g, glow.b)) * 1.22, 0.0, 0.90);",
  "    gl_FragColor = vec4(clamp(glow, 0.0, opacity), opacity);",
  "  } else {",
  "    gl_FragColor = vec4(clamp(color + dither / 255.0, 0.0, 1.0), 1.0);",
  "  }",
  "}",
].join("\n");

// Shared GLSL ES 1.00 noise + deformation functions so the fragment shader and gl.POINTS
// particle pass share pixel-exact crest and wing geometry without CPU particle updates.
const JELLYFISH_SHAPE_GLSL = [
  "float jfHash21(vec2 p) {",
  "  p = fract(p * vec2(123.34, 456.21));",
  "  p += dot(p, p + 45.32);",
  "  return fract(p.x * p.y);",
  "}",
  "",
  "float jfVNoise(vec2 p) {",
  "  vec2 i = floor(p);",
  "  vec2 f = fract(p);",
  "  vec2 u = f * f * (3.0 - 2.0 * f);",
  "  float a = jfHash21(i);",
  "  float b = jfHash21(i + vec2(1.0, 0.0));",
  "  float c = jfHash21(i + vec2(0.0, 1.0));",
  "  float d = jfHash21(i + vec2(1.0, 1.0));",
  "  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);",
  "}",
  "",
  "float jfFbm3(vec2 p) {",
  "  float v = 0.0;",
  "  float amp = 0.52;",
  "  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);",
  "  for (int i = 0; i < 3; i++) {",
  "    v += amp * jfVNoise(p);",
  "    p = rot * p * 2.02 + vec2(11.3, 7.1);",
  "    amp *= 0.50;",
  "  }",
  "  return v;",
  "}",
  "",
  "float jfFbm4(vec2 p) {",
  "  float v = 0.0;",
  "  float amp = 0.50;",
  "  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);",
  "  for (int i = 0; i < 4; i++) {",
  "    v += amp * jfVNoise(p);",
  "    p = rot * p * 2.04 + vec2(5.7, 13.9);",
  "    amp *= 0.50;",
  "  }",
  "  return v;",
  "}",
  "",
  "float jfBaseRadius() {",
  "  return 0.212 + 0.014 * uPlayBloom + 0.016 * uBass;",
  "}",
  "",
  "float jfRingRadius1(float angle, vec2 dir, float t, float baseR) {",
  "  float h = 0.052 * sin(3.0 * angle + t * 0.34 + 0.4)",
  "          + 0.068 * sin(5.0 * angle - t * 0.46 + 1.2)",
  "          + 0.026 * cos(7.0 * angle + t * 0.62 + 2.5)",
  "          + 0.032 * sin(2.0 * angle - t * 0.24 + 0.9);",
  "  float n = jfFbm3(dir * 1.85 + vec2(t * 0.14, -t * 0.11));",
  "  float amp = 1.0 + 0.36 * uMid + 0.14 * uBass;",
  "  return baseR * (1.0 + (h * 2.05 + (n - 0.5) * 0.30) * amp);",
  "}",
  "",
  "float jfRingRadius2(float angle, vec2 dir, float t, float baseR) {",
  "  float h = 0.056 * cos(3.0 * angle - t * 0.31 + 2.4)",
  "          + 0.062 * cos(5.0 * angle + t * 0.42 + 3.5)",
  "          + 0.030 * sin(7.0 * angle - t * 0.58 + 0.7)",
  "          + 0.028 * cos(2.0 * angle + t * 0.28 + 1.9);",
  "  float n = jfFbm3(dir * 2.15 + vec2(-t * 0.12 + 3.7, t * 0.15 - 1.4));",
  "  float amp = 1.0 + 0.38 * uMid + 0.12 * uBass;",
  "  return baseR * 1.075 * (1.0 + (h * 1.95 + (n - 0.5) * 0.32) * amp);",
  "}",
  "",
  "float jfWingEnvelope(float absX, float baseR, float halfW) {",
  "  float rise = smoothstep(baseR * 0.66, baseR * 1.22, absX);",
  "  float span = max(0.28, halfW * 0.56);",
  "  float rel = max(0.0, absX - baseR * 0.88) / span;",
  "  float gauss = exp(-rel * rel * 1.85);",
  "  float edge = 1.0 - smoothstep(halfW * 0.70, halfW * 0.94, absX);",
  "  return rise * gauss * edge;",
  "}",
  "",
  "float jfWingWaveY(float absX, float t, float env, float idx, float sideSign) {",
  "  float amp = (0.048 + 0.026 * uMid + 0.012 * uBass) * env;",
  "  float phase = idx * 2.094 + sideSign * 0.35;",
  "  float w = sin(absX * (15.5 + idx * 1.8) - t * (1.35 + idx * 0.22) + phase)",
  "          + 0.38 * cos(absX * (25.0 - idx * 2.4) + t * (0.95 + idx * 0.16) - phase * 0.6);",
  "  return amp * w * 0.78;",
  "}",
].join("\n");

const JELLYFISH_FRAGMENT = [
  "precision highp float;",
  "uniform vec2 uResolution;",
  "uniform vec2 uOffset;",
  "uniform float uTime;",
  "uniform float uBass;",
  "uniform float uMid;",
  "uniform float uHigh;",
  "uniform float uPlayBloom;",
  "uniform vec3 uColor1;",
  "uniform vec3 uColor2;",
  "uniform vec3 uColor3;",
  "uniform float uWallpaper;",
  "",
  JELLYFISH_SHAPE_GLSL,
  "",
  "void main() {",
  "  float minDim = max(min(uResolution.x, uResolution.y), 1.0);",
  "  vec2 screen = gl_FragCoord.xy / max(uResolution, vec2(1.0)) * 2.0 - 1.0 - uOffset;",
  "  vec2 p = (screen * 0.5 * uResolution) / minDim;",
  "  float halfW = (0.5 * uResolution.x) / minDim;",
  "  float t = uTime;",
  "",
  "  // Slightly horizontally elongated coordinates for organic flow into side wings.",
  "  vec2 pRing = vec2(p.x / 1.18, p.y / 0.96);",
  "  float r = length(pRing);",
  "  float angle = r > 0.0001 ? atan(pRing.y, pRing.x) : 0.0;",
  "  vec2 dir = r > 0.0001 ? (pRing / r) : vec2(1.0, 0.0);",
  "",
  "  float baseR = jfBaseRadius();",
  "  float r1 = jfRingRadius1(angle, dir, t, baseR);",
  "  float r2 = jfRingRadius2(angle, dir, t, baseR);",
  "  float d1 = r - r1;",
  "  float d2 = r - r2;",
  "",
  "  // Keep the inner eye calm & dark so white title and settings pill stay crisp.",
  "  float centerMask = smoothstep(baseR * 0.42, baseR * 0.80, r);",
  "  float outerFade = 1.0 - smoothstep(0.46, 0.72, r);",
  "",
  "  // Domain-warped fBm fields for volumetric plasma smoke & silk filament bending.",
  "  float mistNoise1 = jfFbm4(pRing * 3.8 + vec2(t * 0.12, -t * 0.09));",
  "  float mistNoise2 = jfFbm3(pRing * 6.4 - vec2(t * 0.15, t * 0.12));",
  "  float warp = (mistNoise1 - 0.5) * 1.6 + 0.45 * sin(angle * 4.0 + t * 0.35);",
  "",
  "  // Smooth palette blending across angle, radius, and fBm noise.",
  "  float mixA = smoothstep(-0.85, 0.85, sin(angle * 2.0 + t * 0.22 + mistNoise1 * 2.6));",
  "  float mixB = smoothstep(0.18, 0.88, mistNoise2 * 0.85 + 0.32 * sin(angle * 3.0 - t * 0.28 + 1.4));",
  "  vec3 colShell1 = mix(uColor1, uColor2, mixA * 0.62);",
  "  vec3 colShell2 = mix(uColor2, uColor1, 0.28 + 0.42 * sin(angle * 2.0 - t * 0.18 + 2.1) * 0.5);",
  "  vec3 colWarm = mix(uColor3, mix(uColor1, uColor3, 0.55), 0.35);",
  "",
  "  // Layer 1: Volumetric plasma mist hugging the warped rings and drifting wisps.",
  "  float smoke1 = exp(-abs(d1) * 8.6) * (0.45 + 0.75 * mistNoise1);",
  "  float smoke2 = exp(-abs(d2) * 7.8) * (0.42 + 0.72 * mistNoise2);",
  "  float wisp1 = exp(-max(0.0, d1) * 5.2) * exp(-max(0.0, -d1) * 16.0) * smoothstep(0.32, 0.86, mistNoise1);",
  "  float wisp2 = exp(-max(0.0, d2) * 4.8) * exp(-max(0.0, -d2) * 14.0) * smoothstep(0.34, 0.88, mistNoise2);",
  "  vec3 accum = vec3(0.0);",
  "  float mistGain = (0.36 + 0.12 * uBass + 0.08 * uPlayBloom) * centerMask * outerFade;",
  "  accum += colShell1 * (smoke1 * 0.88 + wisp1 * 0.55) * mistGain;",
  "  accum += colShell2 * (smoke2 * 0.80 + wisp2 * 0.50) * mistGain;",
  "  accum += colWarm * (wisp1 * smoke2 * 0.65) * mixB * mistGain;",
  "",
  "  // Layer 2: Two intertwined silk shells with bright edges + fine topographic contour filaments.",
  "  float resScale = clamp(minDim / 720.0, 0.70, 1.25);",
  "  float lineFreq = mix(310.0, 500.0, clamp((resScale - 0.70) / 0.55, 0.0, 1.0));",
  "  float ridge1 = pow(0.0058 / (abs(d1) + 0.0058), 1.35);",
  "  float ridge2 = pow(0.0054 / (abs(d2) + 0.0054), 1.35);",
  "  float fil1 = pow(max(0.0, 0.5 + 0.5 * sin(d1 * lineFreq - t * 2.1 + warp * 3.8)), 6.0) * exp(-abs(d1) * 15.5);",
  "  float fil2 = pow(max(0.0, 0.5 + 0.5 * sin(d2 * (lineFreq * 1.06) + t * 1.85 - warp * 3.4)), 6.0) * exp(-abs(d2) * 15.0);",
  "",
  "  float shellBoost = (0.85 + 0.25 * uBass + 0.16 * uMid) * centerMask * outerFade;",
  "  vec3 crestCol1 = mix(colShell1, colWarm, mixB * 0.52);",
  "  vec3 crestCol2 = mix(colShell2, colWarm, (1.0 - mixA) * 0.44);",
  "  float jfMax = max(max(uColor1.r, max(uColor1.g, uColor1.b)), max(uColor2.r, max(uColor2.g, uColor2.b)));",
  "  float jfMin = min(min(uColor1.r, min(uColor1.g, uColor1.b)), min(uColor2.r, min(uColor2.g, uColor2.b)));",
  "  float jfChroma = smoothstep(0.04, 0.16, jfMax - jfMin);",
  "  vec3 hotTint = mix(vec3(1.0), vec3(0.95, 1.0, 0.94), jfChroma);",
  "",
  "  accum += crestCol1 * (ridge1 * 0.50 + fil1 * 0.68) * shellBoost;",
  "  accum += crestCol2 * (ridge2 * 0.46 + fil2 * 0.62) * shellBoost;",
  "  float hotPeak = (ridge1 * ridge2 * 1.15 + ridge1 * 0.22 + ridge2 * 0.20) * (0.75 + 0.45 * uHigh);",
  "  accum += mix(colWarm, hotTint, 0.48) * hotPeak * shellBoost * 0.42;",
  "",
  "  // Layer 3: Organic braided side acoustic wings flowing smoothly left and right.",
  "  float absX = abs(p.x);",
  "  float sideSign = p.x >= 0.0 ? 1.0 : -1.0;",
  "  float wingEnv = jfWingEnvelope(absX, baseR, halfW);",
  "  if (wingEnv > 0.002) {",
  "    float yW0 = jfWingWaveY(absX, t, wingEnv, 0.0, sideSign);",
  "    float yW1 = jfWingWaveY(absX, t, wingEnv, 1.0, sideSign);",
  "    float yW2 = jfWingWaveY(absX, t, wingEnv, 2.0, sideSign);",
  "    float yd0 = p.y - yW0;",
  "    float yd1 = p.y - yW1;",
  "    float yd2 = p.y - yW2;",
  "    float wLineFreq = mix(250.0, 390.0, clamp((resScale - 0.70) / 0.55, 0.0, 1.0));",
  "    float wg0 = exp(-abs(yd0) * 34.0) * 0.40 + pow(max(0.0, 0.5 + 0.5 * sin(yd0 * wLineFreq + t * 1.4)), 6.0) * exp(-abs(yd0) * 20.0) * 0.56;",
  "    float wg1 = exp(-abs(yd1) * 36.0) * 0.36 + pow(max(0.0, 0.5 + 0.5 * sin(yd1 * (wLineFreq * 1.08) - t * 1.2 + 1.2)), 6.0) * exp(-abs(yd1) * 22.0) * 0.52;",
  "    float wg2 = exp(-abs(yd2) * 38.0) * 0.28 + pow(max(0.0, 0.5 + 0.5 * sin(yd2 * (wLineFreq * 0.94) + t * 1.1 + 2.4)), 6.0) * exp(-abs(yd2) * 24.0) * 0.42;",
  "    float wingSmoke = (exp(-abs(yd0) * 11.5) + exp(-abs(yd1) * 12.5)) * (0.25 + 0.55 * mistNoise1) * 0.16;",
  "    float wingGain = wingEnv * (0.78 + 0.26 * uMid + 0.18 * uBass);",
  "    accum += mix(uColor2, uColor1, 0.35) * (wg0 + wingSmoke) * wingGain * 0.75;",
  "    accum += mix(uColor1, uColor2, 0.55) * wg1 * wingGain * 0.68;",
  "    accum += mix(uColor3, uColor2, 0.42) * wg2 * wingGain * 0.56;",
  "  }",
  "",
  "  // Soft exponential filmic tone mapping prevents neon washout into flat white.",
  "  vec3 mapped = 1.0 - exp(-accum * 1.45);",
  "  float dither = (jfHash21(gl_FragCoord.xy + fract(t * 7.13)) - 0.5) / 255.0;",
  "  if (uWallpaper > 0.5) {",
  "    float opacity = clamp(max(mapped.r, max(mapped.g, mapped.b)) * 1.18, 0.0, 0.92);",
  "    gl_FragColor = vec4(clamp(mapped + dither, 0.0, opacity), opacity);",
  "  } else {",
  "    vec3 base = mix(vec3(0.032), vec3(0.028, 0.036, 0.038), jfChroma);",
  "    vec3 outCol = base + (1.0 - base) * mapped;",
  "    gl_FragColor = vec4(clamp(outCol + dither, 0.0, 1.0), 1.0);",
  "  }",
  "}",
].join("\n");

const JELLYFISH_POINTS_VERTEX = [
  "precision highp float;",
  "attribute vec4 a_meta;",
  "attribute vec4 a_style;",
  "uniform vec2 uResolution;",
  "uniform vec2 uOffset;",
  "uniform float uTime;",
  "uniform float uBass;",
  "uniform float uMid;",
  "uniform float uHigh;",
  "uniform float uPlayBloom;",
  "uniform float uDpr;",
  "uniform vec3 uColor1;",
  "uniform vec3 uColor2;",
  "uniform vec3 uColor3;",
  "varying vec3 v_color;",
  "varying float v_alpha;",
  "",
  JELLYFISH_SHAPE_GLSL,
  "",
  "void main() {",
  "  float minDim = max(min(uResolution.x, uResolution.y), 1.0);",
  "  float halfW = (0.5 * uResolution.x) / minDim;",
  "  float halfH = (0.5 * uResolution.y) / minDim;",
  "  float t = uTime;",
  "  float baseR = jfBaseRadius();",
  "",
  "  float speed = a_meta.z * (0.34 + 0.62 * uHigh + 0.18 * uBass);",
  "  float life = fract(a_meta.y + t * speed);",
  "  float fade = smoothstep(0.0, 0.16, life) * smoothstep(1.0, 0.30, life);",
  "  float twinkle = 0.52 + 0.48 * sin(t * (2.6 + a_meta.z * 5.2) + a_style.w);",
  "  float kind = a_meta.w;",
  "",
  "  vec2 p = vec2(0.0);",
  "  float alpha = fade * twinkle;",
  "",
  "  if (kind < 1.5) {",
  "    float angle = a_meta.x + sin(t * 0.25 + a_style.w) * 0.03;",
  "    vec2 dir = vec2(cos(angle), sin(angle));",
  "    float rr = kind < 0.5 ? jfRingRadius1(angle, dir, t, baseR) : jfRingRadius2(angle, dir, t, baseR);",
  "    float drift = life * (0.042 + 0.022 * uHigh) + a_style.y;",
  "    vec2 pRing = dir * (rr + drift);",
  "    p = vec2(pRing.x * 1.18, pRing.y * 0.96);",
  "    float prom = smoothstep(baseR * 0.80, baseR * 1.24, rr);",
  "    alpha *= (0.42 + 0.72 * prom) * (0.68 + 0.42 * uHigh + 0.16 * uBass);",
  "  } else if (kind < 2.5) {",
  "    float sideSign = a_style.w > 3.14159 ? 1.0 : -1.0;",
  "    float absX = baseR * 0.76 + a_meta.x * max(0.20, halfW * 0.78 - baseR * 0.76);",
  "    float env = jfWingEnvelope(absX, baseR, halfW);",
  "    float idx = mod(floor(a_style.w * 2.0), 3.0);",
  "    float wy = jfWingWaveY(absX, t, env, idx, sideSign);",
  "    float yOff = (a_style.y * 0.85) + (life - 0.5) * 0.032 * (sideSign >= 0.0 ? 1.0 : -1.0);",
  "    p = vec2(sideSign * absX, wy + yOff);",
  "    alpha *= env * (0.72 + 0.44 * uHigh);",
  "  } else {",
  "    vec2 raw = vec2((a_meta.x / 6.2831853) * 2.0 - 1.0, a_style.y * 32.0);",
  "    float driftX = fract((raw.x * 0.5 + 0.5) + t * 0.008 * (a_meta.z - 0.25)) * 2.0 - 1.0;",
  "    float driftY = fract((raw.y * 0.5 + 0.5) + t * 0.006 * (sin(a_style.w))) * 2.0 - 1.0;",
  "    p = vec2(driftX * halfW * 0.96, driftY * halfH * 0.94);",
  "    float centerClear = smoothstep(baseR * 0.52, baseR * 0.86, length(p / vec2(1.18, 0.96)));",
  "    alpha *= 0.34 * centerClear;",
  "  }",
  "",
  "  vec2 screen = (p * minDim) / (0.5 * uResolution) + uOffset;",
  "  gl_Position = vec4(screen, 0.0, 1.0);",
  "  gl_PointSize = clamp(a_style.x * uDpr * (0.90 + 0.25 * uHigh + 0.14 * twinkle), 1.4, 9.0);",
  "",
  "  float cSel = a_style.z;",
  "  vec3 sparkCol = cSel < 0.45",
  "    ? mix(uColor1, uColor2, cSel / 0.45)",
  "    : mix(uColor2, uColor3, (cSel - 0.45) / 0.55);",
  "  v_color = mix(sparkCol, vec3(0.96, 1.0, 0.92), 0.28 + 0.22 * twinkle);",
  "  v_alpha = clamp(alpha, 0.0, 0.95);",
  "}",
].join("\n");

const JELLYFISH_POINTS_FRAGMENT = [
  "precision highp float;",
  "varying vec3 v_color;",
  "varying float v_alpha;",
  "",
  "void main() {",
  "  vec2 c = gl_PointCoord - 0.5;",
  "  float d = length(c) * 2.0;",
  "  if (d > 1.0) discard;",
  "  float core = exp(-d * d * 9.0);",
  "  float halo = pow(max(0.0, 1.0 - d), 2.3) * 0.52;",
  "  float a = (core + halo) * v_alpha;",
  "  vec3 col = mix(v_color, vec3(1.0, 0.99, 0.94), core * 0.65);",
  "  gl_FragColor = vec4(col, a);",
  "}",
].join("\n");

function jfClamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function jfRgbToHsl(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function jfHslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

function jfHueDist(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

class WaveFieldRenderer {
  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    const vertex = this.compile(gl.VERTEX_SHADER, WAVE_FIELD_VERTEX);
    const fragment = this.compile(gl.FRAGMENT_SHADER, WAVE_FIELD_FRAGMENT);
    this.program = gl.createProgram();
    gl.attachShader(this.program, vertex);
    gl.attachShader(this.program, fragment);
    gl.linkProgram(this.program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(this.program));
    }
    this.silkPosLoc = gl.getAttribLocation(this.program, "a_position");
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.useProgram(this.program);
    gl.enableVertexAttribArray(this.silkPosLoc);
    gl.vertexAttribPointer(this.silkPosLoc, 2, gl.FLOAT, false, 0, 0);
    this.uniforms = {
      size: gl.getUniformLocation(this.program, "u_size"),
      offset: gl.getUniformLocation(this.program, "u_offset"),
      motion: gl.getUniformLocation(this.program, "u_motion"),
      detail: gl.getUniformLocation(this.program, "u_detail"),
      palette: gl.getUniformLocation(this.program, "u_palette[0]"),
      wallpaper: gl.getUniformLocation(this.program, "u_wallpaper"),
    };
    this.palette = new Float32Array(12);

    // Lazy-allocated WebGL1 programs and particle VBO for the "jellyfish" preset.
    this.jfProgram = null;
    this.jfPosLoc = -1;
    this.jfUniforms = null;
    this.jfPointsProgram = null;
    this.jfPointsBuffer = null;
    this.jfPointsCount = 0;
    this.jfPointAttribs = null;
    this.jfPointUniforms = null;
    this.jfColors = [
      new Float32Array(3),
      new Float32Array(3),
      new Float32Array(3),
    ];
  }

  compile(type, source) {
    const { gl } = this;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(error);
    }
    return shader;
  }

  ensureJellyfish(mobile) {
    const { gl } = this;
    const desiredCount = mobile ? 380 : 620;
    if (!this.jfProgram) {
      const vs = this.compile(gl.VERTEX_SHADER, WAVE_FIELD_VERTEX);
      const fs = this.compile(gl.FRAGMENT_SHADER, JELLYFISH_FRAGMENT);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const err = gl.getProgramInfoLog(prog);
        gl.deleteProgram(prog);
        throw new Error(err);
      }
      this.jfProgram = prog;
      this.jfPosLoc = gl.getAttribLocation(prog, "a_position");
      this.jfUniforms = {
        resolution: gl.getUniformLocation(prog, "uResolution"),
        offset: gl.getUniformLocation(prog, "uOffset"),
        time: gl.getUniformLocation(prog, "uTime"),
        bass: gl.getUniformLocation(prog, "uBass"),
        mid: gl.getUniformLocation(prog, "uMid"),
        high: gl.getUniformLocation(prog, "uHigh"),
        playBloom: gl.getUniformLocation(prog, "uPlayBloom"),
        color1: gl.getUniformLocation(prog, "uColor1"),
        color2: gl.getUniformLocation(prog, "uColor2"),
        color3: gl.getUniformLocation(prog, "uColor3"),
        wallpaper: gl.getUniformLocation(prog, "uWallpaper"),
      };
    }

    if (!this.jfPointsProgram) {
      const pvs = this.compile(gl.VERTEX_SHADER, JELLYFISH_POINTS_VERTEX);
      const pfs = this.compile(gl.FRAGMENT_SHADER, JELLYFISH_POINTS_FRAGMENT);
      const pprog = gl.createProgram();
      gl.attachShader(pprog, pvs);
      gl.attachShader(pprog, pfs);
      gl.linkProgram(pprog);
      gl.deleteShader(pvs);
      gl.deleteShader(pfs);
      if (!gl.getProgramParameter(pprog, gl.LINK_STATUS)) {
        const err = gl.getProgramInfoLog(pprog);
        gl.deleteProgram(pprog);
        throw new Error(err);
      }
      this.jfPointsProgram = pprog;
      this.jfPointAttribs = {
        meta: gl.getAttribLocation(pprog, "a_meta"),
        style: gl.getAttribLocation(pprog, "a_style"),
      };
      this.jfPointUniforms = {
        resolution: gl.getUniformLocation(pprog, "uResolution"),
        offset: gl.getUniformLocation(pprog, "uOffset"),
        time: gl.getUniformLocation(pprog, "uTime"),
        bass: gl.getUniformLocation(pprog, "uBass"),
        mid: gl.getUniformLocation(pprog, "uMid"),
        high: gl.getUniformLocation(pprog, "uHigh"),
        playBloom: gl.getUniformLocation(pprog, "uPlayBloom"),
        dpr: gl.getUniformLocation(pprog, "uDpr"),
        color1: gl.getUniformLocation(pprog, "uColor1"),
        color2: gl.getUniformLocation(pprog, "uColor2"),
        color3: gl.getUniformLocation(pprog, "uColor3"),
      };
    }

    if (!this.jfPointsBuffer || this.jfPointsCount !== desiredCount) {
      if (this.jfPointsBuffer) gl.deleteBuffer(this.jfPointsBuffer);
      const data = new Float32Array(desiredCount * 8);
      const shellEnd = Math.round(desiredCount * 0.66);
      const wingEnd = Math.round(desiredCount * 0.84);
      for (let i = 0; i < desiredCount; i += 1) {
        const off = i * 8;
        const r1 = (i * 0.6180339887) % 1;
        const r2 = (i * 0.3819660113 + 0.17) % 1;
        const r3 = (i * 0.7548776662) % 1;
        const r4 = (i * 0.5698402910) % 1;
        const r5 = (i * 0.2718281828) % 1;

        let kind = 3.0;
        let metaX = r1 * Math.PI * 2;
        let size = 1.8 + r4 * 1.4;
        let scatter = (r3 - 0.5) * 0.062;
        if (i < shellEnd) {
          kind = i % 2 === 0 ? 0.0 : 1.0;
          size = 1.8 + r4 * 2.4; // 1.8..4.2px crisp crest sparkles
          scatter = (r3 - 0.36) * 0.056;
        } else if (i < wingEnd) {
          kind = 2.0;
          metaX = r1; // 0..1 normalized horizontal wing distance
          size = 1.8 + r4 * 1.9;
          scatter = (r3 - 0.5) * 0.048;
        } else {
          kind = 3.0;
          size = 1.8 + r4 * 1.0;
          scatter = (r3 - 0.5) * 0.0625;
        }

        data[off] = metaX;
        data[off + 1] = r2;
        data[off + 2] = 0.22 + r5 * 0.30;
        data[off + 3] = kind;
        data[off + 4] = size;
        data[off + 5] = scatter;
        data[off + 6] = (i * 0.4321) % 1;
        data[off + 7] = r5 * Math.PI * 2;
      }
      this.jfPointsBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.jfPointsBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      this.jfPointsCount = desiredCount;
    }
  }

  resolveJellyfishColors(palette) {
    const p0 = palette?.[0] || [16, 185, 129];
    const p1 = palette?.[1] || [52, 211, 153];
    const p2 = palette?.[2] || [45, 212, 191];
    const p3 = palette?.[3] || [250, 204, 21];
    const key = `${Math.round(p0[0])},${Math.round(p0[1])},${Math.round(p0[2])}|${Math.round(p1[0])},${Math.round(p1[1])},${Math.round(p1[2])}|${Math.round(p2[0])},${Math.round(p2[1])},${Math.round(p2[2])}|${Math.round(p3[0])},${Math.round(p3[1])},${Math.round(p3[2])}`;
    if (this._jfPaletteKey === key && this.jfColors) return;
    this._jfPaletteKey = key;

    const [h0, s0, l0] = jfRgbToHsl(p0[0] / 255, p0[1] / 255, p0[2] / 255);
    const [h1, s1, l1] = jfRgbToHsl(p1[0] / 255, p1[1] / 255, p1[2] / 255);
    const [h2, s2, l2] = jfRgbToHsl(p2[0] / 255, p2[1] / 255, p2[2] / 255);
    const [h3, s3, l3] = jfRgbToHsl(p3[0] / 255, p3[1] / 255, p3[2] / 255);

    if (Math.max(s0, s1, s2, s3) < 0.08) {
      const g1 = jfClamp01(0.76 + (l0 + l1) * 0.10);
      const g2 = jfClamp01(0.60 + l2 * 0.20);
      const g3 = jfClamp01(0.88 + l3 * 0.10);
      this.jfColors[0].set([g1, g1, g1]);
      this.jfColors[1].set([g2, g2, g2]);
      this.jfColors[2].set([g3, g3, g3]);
      return;
    }

    const mono2 = jfClamp01((26 - Math.min(jfHueDist(h0, h2), jfHueDist(h1, h2))) / 26);
    const mono3 = jfClamp01((32 - Math.min(jfHueDist(h0, h3), jfHueDist(h1, h3), jfHueDist(h2, h3))) / 32);

    const c1 = jfHslToRgb(
      h0 * 0.55 + h1 * 0.45,
      Math.max(0.72, Math.min(0.95, Math.max(s0, s1) * 1.15)),
      jfClamp01(0.49 + ((l0 + l1) * 0.5 - 0.5) * 0.24),
    );
    const c2 = jfHslToRgb(
      h2 + 34 * mono2,
      Math.max(0.72, Math.min(0.95, s2 * 1.16 + 0.08 * mono2)),
      jfClamp01(0.54 + (l2 - 0.5) * 0.24),
    );
    const c3 = jfHslToRgb(
      h3 - 42 * mono3,
      Math.max(0.74, Math.min(0.96, s3 * 1.14 + 0.10 * mono3)),
      jfClamp01(0.60 + (l3 - 0.5) * 0.22),
    );

    this.jfColors[0].set(c1);
    this.jfColors[1].set(c2);
    this.jfColors[2].set(c3);
  }

  releaseJellyfish() {
    const { gl } = this;
    if (!gl || gl.isContextLost()) {
      this.jfProgram = null;
      this.jfPointsProgram = null;
      this.jfPointsBuffer = null;
      this.jfPointsCount = 0;
      return;
    }
    if (this.jfProgram) {
      gl.deleteProgram(this.jfProgram);
      this.jfProgram = null;
      this.jfUniforms = null;
      this.jfPosLoc = -1;
    }
    if (this.jfPointsProgram) {
      gl.deleteProgram(this.jfPointsProgram);
      this.jfPointsProgram = null;
      this.jfPointUniforms = null;
      this.jfPointAttribs = null;
    }
    if (this.jfPointsBuffer) {
      gl.deleteBuffer(this.jfPointsBuffer);
      this.jfPointsBuffer = null;
      this.jfPointsCount = 0;
    }
  }

  destroy() {
    this.releaseJellyfish();
    const { gl } = this;
    if (!gl || gl.isContextLost()) {
      this.program = null;
      this.buffer = null;
      return;
    }
    if (this.program) {
      gl.deleteProgram(this.program);
      this.program = null;
    }
    if (this.buffer) {
      gl.deleteBuffer(this.buffer);
      this.buffer = null;
    }
  }

  paint(size, wave) {
    if (wave.mode === "jellyfish") {
      this.paintJellyfish(size, wave);
      return;
    }
    const { canvas, gl, uniforms } = this;
    const area = Math.max(1, size.width * size.height);
    // Downscale soft Silk shader aggressively (GPU bilinear upscale looks smooth, ~3x fewer fragments).
    const scale = wave.mobile
      ? Math.max(0.45, Math.min(0.65, Math.sqrt(320000 / area)))
      : Math.min(0.45, Math.sqrt(450000 / area));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.silkPosLoc);
    gl.vertexAttribPointer(this.silkPosLoc, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    for (let index = 0; index < 12; index += 1) {
      this.palette[index] = wave.palette[Math.floor(index / 3)][index % 3] / 255;
    }
    gl.uniform2f(uniforms.size, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(uniforms.offset, wave.centerOffsetNorm || 0, wave.centerOffsetY || 0);
    gl.uniform4f(
      uniforms.motion,
      wave.reduced ? 0 : wave.time,
      wave.reduced ? 0 : wave.spin,
      wave.open,
      wave.beat ?? wave.pulse ?? 0,
    );
    gl.uniform3f(uniforms.detail, wave.mid || 0, wave.treble || 0, wave.bounce || 0);
    gl.uniform3fv(uniforms.palette, this.palette);
    gl.uniform1f(uniforms.wallpaper, Number(wave.wallpaper));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  paintJellyfish(size, wave) {
    const { canvas, gl } = this;
    this.ensureJellyfish(wave.mobile);
    this.resolveJellyfishColors(wave.palette);

    const area = Math.max(1, size.width * size.height);
    const scale = wave.mobile
      ? Math.max(0.48, Math.min(0.75, Math.sqrt(420000 / area)))
      : Math.min(0.68, Math.sqrt(750000 / area));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const bufW = gl.drawingBufferWidth;
    const bufH = gl.drawingBufferHeight;
    const time = wave.reduced ? 0 : wave.time;
    const bass = Math.max(0, Math.min(1.5, wave.beat ?? wave.pulse ?? 0));
    const mid = Math.max(0, Math.min(1.5, wave.mid || 0));
    const high = Math.max(0, Math.min(1.5, wave.treble || 0));
    const playBloom = Math.max(0, Math.min(1.0, wave.playBloom || 0));
    const offX = wave.centerOffsetNorm || 0;
    const offY = wave.centerOffsetY || 0;
    const [c1, c2, c3] = this.jfColors;

    gl.viewport(0, 0, bufW, bufH);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Pass 1: Domain-warped bioluminescent plasma, two silk shells, and braided wings.
    const u = this.jfUniforms;
    gl.useProgram(this.jfProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.jfPosLoc);
    gl.vertexAttribPointer(this.jfPosLoc, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(u.resolution, bufW, bufH);
    gl.uniform2f(u.offset, offX, offY);
    gl.uniform1f(u.time, time);
    gl.uniform1f(u.bass, bass);
    gl.uniform1f(u.mid, mid);
    gl.uniform1f(u.high, high);
    gl.uniform1f(u.playBloom, playBloom);
    gl.uniform3fv(u.color1, c1);
    gl.uniform3fv(u.color2, c2);
    gl.uniform3fv(u.color3, c3);
    gl.uniform1f(u.wallpaper, Number(Boolean(wave.wallpaper)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: Sparkling bioluminescent dust hugging the live crests via gl.POINTS.
    const pu = this.jfPointUniforms;
    const pa = this.jfPointAttribs;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(this.jfPointsProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.jfPointsBuffer);
    gl.enableVertexAttribArray(pa.meta);
    gl.vertexAttribPointer(pa.meta, 4, gl.FLOAT, false, 32, 0);
    if (pa.style >= 0) {
      gl.enableVertexAttribArray(pa.style);
      gl.vertexAttribPointer(pa.style, 4, gl.FLOAT, false, 32, 16);
    }
    gl.uniform2f(pu.resolution, bufW, bufH);
    gl.uniform2f(pu.offset, offX, offY);
    gl.uniform1f(pu.time, time);
    gl.uniform1f(pu.bass, bass);
    gl.uniform1f(pu.mid, mid);
    gl.uniform1f(pu.high, high);
    gl.uniform1f(pu.playBloom, playBloom);
    gl.uniform1f(pu.dpr, scale);
    gl.uniform3fv(pu.color1, c1);
    gl.uniform3fv(pu.color2, c2);
    gl.uniform3fv(pu.color3, c3);
    gl.drawArrays(gl.POINTS, 0, this.jfPointsCount);

    if (pa.style >= 0) gl.disableVertexAttribArray(pa.style);
    if (pa.meta >= 0) gl.disableVertexAttribArray(pa.meta);
    gl.disable(gl.BLEND);
  }
}
