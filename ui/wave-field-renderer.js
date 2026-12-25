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
  "  vec3 coreColor = mix(u_palette[0], u_palette[2], 0.18 + dye * 0.56);",
  "  vec3 deepColor = mix(vec3(0.12, 0.065, 0.27), u_palette[2] * 0.57, 0.59);",
  "  float deepFold = smoothstep(-0.15, 0.90, sin(q.x * 3.2 - q.y * 2.85 - twist + 1.4));",
  "  coreColor = mix(coreColor, deepColor, deepFold * 0.57);",
  "  vec3 edgeColor = mix(u_palette[1], u_palette[3], 0.33 + lower * 0.12);",
  "  float outer = smoothstep(0.045, 0.58, density);",
  "  float inside = smoothstep(0.30, 0.84, density);",
  "  vec3 base = vec3(0.041, 0.029, 0.049);",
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
  "  vec3 seamColor = mix(edgeColor, vec3(1.0, 0.94, 0.93), 0.18 + treble * 0.11);",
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
    const position = gl.getAttribLocation(this.program, "a_position");
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.useProgram(this.program);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    this.uniforms = {
      size: gl.getUniformLocation(this.program, "u_size"),
      offset: gl.getUniformLocation(this.program, "u_offset"),
      motion: gl.getUniformLocation(this.program, "u_motion"),
      detail: gl.getUniformLocation(this.program, "u_detail"),
      palette: gl.getUniformLocation(this.program, "u_palette[0]"),
      wallpaper: gl.getUniformLocation(this.program, "u_wallpaper"),
    };
    this.palette = new Float32Array(12);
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

  paint(size, wave) {
    const { canvas, gl, uniforms } = this;
    const area = Math.max(1, size.width * size.height);
    // Keep desktop crisp and cap Android WebView fragments for consistent 60 FPS.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = wave.mobile
      ? Math.max(0.5, Math.min(1, Math.sqrt(360000 / area)))
      : Math.min(dpr, Math.sqrt(1900000 / area));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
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
}
