// Liquid glass in one WebGL2 fragment shader.
//
// Any element with a `data-glass` attribute becomes a glass surface. Elements that share a `data-group` are folded
// into one surface with a smooth union, so they bridge into a single blob as they come close. The renderer paints a
// backdrop into a texture, builds a small blur pyramid from it, and draws every glass group over it: edge refraction,
// chromatic dispersion, a blurred and tinted body, and directional rim light.

export const PRESETS = {
  regular: {
    blur: 13, refract: 24, zone: 34, exp: 3.2, chroma: 0.14, tint: 0.08, sat: 1.5, lift: 0.02,
    rim: 0.55, light: 118, shadow: 0.24,
  },
  clear: {
    blur: 2.5, refract: 34, zone: 26, exp: 2.2, chroma: 0.26, tint: 0.02, sat: 1.15, lift: 0.0,
    rim: 0.8, light: 118, shadow: 0.16,
  },
}

const LEVEL_SIGMA = [0, 4.5, 10, 22]
const MAX_MEMBERS = 8
export const SCENES = ['aurora', 'rings', 'type']

const VERT = `#version 300 es
in vec2 a;
out vec2 v_uv;
void main() { v_uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`

const BACKDROP_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform vec2 u_res;
uniform float u_dpr;
uniform float u_time;
uniform float u_scroll;
uniform float u_dim;
uniform int u_scene;
uniform sampler2D u_type;

vec3 pal(float t) { return 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + t)); }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec3 aurora(vec2 q, vec2 vp, float t) {
  vec2 uv = q / vp;
  vec2 asp = vec2(vp.x / vp.y, 1.0);
  vec3 c = vec3(0.02, 0.025, 0.07);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec2 pos = vec2(0.5 + 0.46 * sin(t * 0.17 + fi * 2.1), 0.5 + 0.42 * cos(t * 0.13 + fi * 1.7 + 1.0));
    float d = length((uv - pos) * asp);
    c += pal(fi * 0.17 + 0.05 + t * 0.008) * exp(-d * d * 4.2) * 0.62;
  }
  vec2 g = abs(fract(q / 56.0 - 0.5) - 0.5) * 56.0;
  float line = 1.0 - smoothstep(0.0, 1.3, min(g.x, g.y));
  vec2 dc = abs(fract(q / 56.0) - 0.5) * 56.0;
  float dots = 1.0 - smoothstep(1.6, 2.6, length(dc));
  c += vec3(1.0) * (line * 0.09 + dots * 0.22);
  c = 1.0 - exp(-c * 1.5);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(vec3(l), c, 1.6);
}

vec3 rings(vec2 q, vec2 vp, float t) {
  vec2 c = vec2(vp.x * (0.62 + 0.06 * sin(t * 0.2)), vp.y * (0.42 + 0.05 * cos(t * 0.17)));
  float r = length(q - c);
  float s = sin(r * 0.075 - t * 0.7);
  vec3 col = pal(r / 900.0 + 0.1 + t * 0.01);
  col *= 0.2 + 0.8 * smoothstep(-0.12, 0.12, s);
  vec2 c2 = vec2(vp.x * 0.18, vp.y * 0.78);
  float r2 = length(q - c2);
  float s2 = sin(r2 * 0.09 + t * 0.5);
  col += pal(r2 / 700.0 + 0.55) * 0.45 * smoothstep(-0.1, 0.1, s2);
  return col;
}

void main() {
  vec2 vp = u_res / u_dpr;
  vec2 q = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_dpr;
  q.y += u_scroll * 0.28;
  vec3 c;
  if (u_scene == 0) c = aurora(q, vp, u_time);
  else if (u_scene == 1) c = rings(q, vp, u_time);
  else {
    vec2 tq = vec2(q.x, q.y - u_scroll * 0.28 * 0.0) / vp;
    tq.y = clamp(tq.y, 0.0, 1.0);
    c = texture(u_type, vec2(tq.x, tq.y)).rgb;
  }
  c *= u_dim;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`

const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_src;
uniform vec2 u_dir;
void main() {
  vec4 c = texture(u_src, v_uv) * 0.2270270270;
  c += texture(u_src, v_uv + u_dir * 1.3846153846) * 0.3162162162;
  c += texture(u_src, v_uv - u_dir * 1.3846153846) * 0.3162162162;
  c += texture(u_src, v_uv + u_dir * 3.2307692308) * 0.0702702703;
  c += texture(u_src, v_uv - u_dir * 3.2307692308) * 0.0702702703;
  o = c;
}`

const BLIT_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_src;
void main() { o = vec4(texture(u_src, v_uv).rgb, 1.0); }`

const GLASS_FRAG = `#version 300 es
precision highp float;
out vec4 o;

uniform sampler2D u_l0;
uniform sampler2D u_l1;
uniform sampler2D u_l2;
uniform sampler2D u_l3;
uniform vec4 u_sigma;
uniform vec2 u_res;
uniform float u_dpr;
uniform float u_count;
uniform float u_spacing;
uniform vec4 u_rect[${MAX_MEMBERS}];
uniform float u_rad[${MAX_MEMBERS}];
uniform float u_blur;
uniform float u_refract;
uniform float u_zone;
uniform float u_exp;
uniform float u_chroma;
uniform vec4 u_tint;
uniform float u_sat;
uniform float u_lift;
uniform float u_rimK;
uniform vec2 u_light;
uniform vec3 u_shadow;
uniform float u_opacity;
uniform float u_dark;

float sdRR(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec2 nRR(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  if (q.x > 0.0 && q.y > 0.0) return normalize(q) * s;
  return q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);
}

struct F { float d; vec2 n; float hm; };

// Smooth union of the members. The blend radius shrinks to zero where two edges face the same way, so flat sides placed
// next to each other do not swell, while opposing edges across a gap bridge into one blob.
F field(vec2 p) {
  F f;
  vec2 q0 = p - u_rect[0].xy;
  f.d = sdRR(q0, u_rect[0].zw, u_rad[0]);
  f.n = nRR(q0, u_rect[0].zw, u_rad[0]);
  f.hm = min(u_rect[0].z, u_rect[0].w);
  for (int i = 1; i < ${MAX_MEMBERS}; i++) {
    if (float(i) >= u_count) break;
    vec2 q = p - u_rect[i].xy;
    float di = sdRR(q, u_rect[i].zw, u_rad[i]);
    vec2 ni = nRR(q, u_rect[i].zw, u_rad[i]);
    float k = max(u_spacing * (1.0 - dot(f.n, ni)) * 0.5, 0.0001);
    float h = clamp(0.5 + 0.5 * (di - f.d) / k, 0.0, 1.0);
    f.d = mix(di, f.d, h) - k * h * (1.0 - h);
    vec2 m = mix(ni, f.n, h);
    f.n = length(m) > 0.001 ? normalize(m) : vec2(0.0);
    f.hm = mix(min(u_rect[i].z, u_rect[i].w), f.hm, h);
  }
  return f;
}

vec3 level(int i, vec2 uv) {
  if (i == 0) return texture(u_l0, uv).rgb;
  if (i == 1) return texture(u_l1, uv).rgb;
  if (i == 2) return texture(u_l2, uv).rgb;
  return texture(u_l3, uv).rgb;
}

vec3 backdropAt(vec2 p, int lo, int hi, float t) {
  vec2 uv = clamp(p / u_res, vec2(0.0), vec2(1.0));
  return mix(level(lo, uv), level(hi, uv), t);
}

float rimBand(float dist, float w) { return 1.0 - smoothstep(0.0, w, dist); }

void main() {
  vec2 p = gl_FragCoord.xy;
  F f = field(p);
  float cov = 1.0 - smoothstep(-0.5, 0.5, f.d);

  float sa = 0.0;
  if (f.d < u_shadow.x * 3.0 + 2.0) {
    F fs = field(p + vec2(0.0, u_shadow.y));
    sa = (1.0 - smoothstep(-u_shadow.x * 0.5, u_shadow.x * 1.6, fs.d)) * u_shadow.z;
  }
  if (cov <= 0.0) { o = vec4(0.0, 0.0, 0.0, sa * u_opacity); return; }

  float dist = max(-f.d, 0.0);
  float zone = max(min(u_zone, f.hm * 0.92), 1.0);
  float infl = pow(1.0 - smoothstep(0.0, zone, dist), u_exp);
  vec2 off = f.n * infl * u_refract;

  int lo = 0;
  if (u_blur >= u_sigma.y) lo = 1;
  if (u_blur >= u_sigma.z) lo = 2;
  if (u_blur >= u_sigma.w) lo = 3;
  int hi = min(lo + 1, 3);
  float t = clamp((u_blur - u_sigma[lo]) / max(u_sigma[hi] - u_sigma[lo], 0.0001), 0.0, 1.0);
  if (lo == 3) t = 0.0;

  vec3 col;
  col.r = backdropAt(p - off * (1.0 + u_chroma), lo, hi, t).r;
  col.g = backdropAt(p - off, lo, hi, t).g;
  col.b = backdropAt(p - off * (1.0 - u_chroma), lo, hi, t).b;

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, u_sat);
  col = mix(col, u_tint.rgb, u_tint.a);
  col += u_lift;

  float px = u_dpr;
  vec2 L = normalize(u_light);
  float key = pow(max(dot(f.n, L), 0.0), 1.6);
  float kick = pow(max(dot(f.n, -L), 0.0), 2.2) * 0.45;
  float hair = rimBand(dist, 1.7 * px);
  float wide = rimBand(dist, max(zone * 0.5, 6.0 * px));
  float rim = hair * (0.1 + key * 0.95 + kick) + wide * (0.05 + key * 0.14);
  col *= 1.0 - 0.07 * hair;
  col += rim * u_rimK;

  float a = cov + sa * (1.0 - cov);
  o = vec4(clamp(col, 0.0, 1.0) * cov, a) * u_opacity;
}`

function compile(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
  return s
}

function program(gl, frag) {
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag))
  gl.bindAttribLocation(p, 0, 'a')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const uniforms = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)
    const name = info.name.replace(/\[0\]$/, '')
    uniforms[name] = gl.getUniformLocation(p, info.name)
  }
  return { p, u: uniforms }
}

export class LiquidGlass {
  constructor(canvas, opts = {}) {
    this.canvas = canvas
    this.scene = opts.scene || 'aurora'
    this.preset = opts.preset || 'regular'
    this.overrides = {}
    this.dim = 1
    this.ok = false
    this.groupCounter = 0
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
    if (!gl) return
    this.gl = gl
    try {
      this.progBackdrop = program(gl, BACKDROP_FRAG)
      this.progBlur = program(gl, BLUR_FRAG)
      this.progBlit = program(gl, BLIT_FRAG)
      this.progGlass = program(gl, GLASS_FRAG)
    } catch (e) {
      console.warn('liquid-glass: shader build failed', e)
      return
    }
    const vbo = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.typeTex = gl.createTexture()
    this.ok = true
    this.resize()
  }

  setScene(name) {
    this.scene = name
    if (name === 'type') this._paintType()
  }

  setPreset(name) {
    this.preset = name
    this.overrides = {}
  }

  _target(w, h) {
    const gl = this.gl
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fbo = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fbo, w, h }
  }

  _free(t) {
    if (!t) return
    this.gl.deleteTexture(t.tex)
    this.gl.deleteFramebuffer(t.fbo)
  }

  resize() {
    if (!this.ok) return
    const gl = this.gl
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.max(2, Math.round(window.innerWidth * dpr))
    const h = Math.max(2, Math.round(window.innerHeight * dpr))
    if (this.w === w && this.h === h && this.dpr === dpr) return
    this.w = w
    this.h = h
    this.dpr = dpr
    this.canvas.width = w
    this.canvas.height = h
    ;[this.l0, ...(this.levels || []), ...(this.temps || [])].forEach((t) => this._free(t))
    this.l0 = this._target(w, h)
    this.levels = []
    this.temps = []
    for (let i = 1; i <= 3; i++) {
      const lw = Math.max(2, w >> i)
      const lh = Math.max(2, h >> i)
      this.levels.push(this._target(lw, lh))
      this.temps.push(this._target(lw, lh))
    }
    if (this.scene === 'type') this._paintType()
  }

  // harness patch: use a fixed image as the backdrop (scene 'type' samples typeTex)
  setBackdropImage(img) {
    this._img = img
    this.scene = 'type'
    this._paintType()
  }

  _paintType() {
    if (this._img) {
      const gl = this.gl
      gl.bindTexture(gl.TEXTURE_2D, this.typeTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this._img)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return
    }
    const gl = this.gl
    const w = Math.max(2, window.innerWidth)
    const h = Math.max(2, window.innerHeight)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')
    const bg = g.createLinearGradient(0, 0, w, h)
    bg.addColorStop(0, '#ff5f6d')
    bg.addColorStop(0.5, '#6a3df0')
    bg.addColorStop(1, '#00c6ff')
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    g.fillStyle = 'rgba(0,0,0,0.5)'
    g.fillRect(0, 0, w, h)
    const size = Math.max(120, Math.min(w * 0.3, h * 0.42))
    g.font = `800 ${size}px -apple-system, "SF Pro Display", Inter, Helvetica, Arial, sans-serif`
    g.textBaseline = 'top'
    const words = ['GLASS', 'LIGHT', 'BEND']
    const cols = ['#ffe259', '#ffffff', '#7df9ff']
    words.forEach((word, i) => {
      g.fillStyle = cols[i]
      g.fillText(word, -size * 0.04 + i * size * 0.18, i * size * 0.86 - size * 0.05)
    })
    gl.bindTexture(gl.TEXTURE_2D, this.typeTex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /** Read every [data-glass] element into groups of members, in CSS px. */
  collect() {
    const groups = new Map()
    const vh = window.innerHeight
    const vw = window.innerWidth
    for (const el of document.querySelectorAll('[data-glass]')) {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1 || r.bottom < -120 || r.top > vh + 120 || r.right < -120 || r.left > vw + 120) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      let op = 1
      for (let n = el, i = 0; n && n !== document.body && i < 6; n = n.parentElement, i++) {
        op *= parseFloat(getComputedStyle(n).opacity)
      }
      if (op < 0.01) continue
      const key = el.dataset.group || (el._lgId ||= `g${++this.groupCounter}`)
      let g = groups.get(key)
      if (!g) {
        g = { members: [], spacing: parseFloat(el.dataset.spacing) || 0, variant: el.dataset.variant || null, opacity: op, dark: 0 }
        groups.set(key, g)
      }
      if (g.members.length >= MAX_MEMBERS) continue
      const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2)
      g.members.push({ x: r.left, y: r.top, w: r.width, h: r.height, r: radius })
    }
    return [...groups.values()]
  }

  params(variant) {
    return { ...PRESETS[variant || this.preset], ...this.overrides }
  }

  render(time, scroll) {
    if (!this.ok) return
    const gl = this.gl
    this.resize()
    const { w, h, dpr } = this
    gl.disable(gl.BLEND)
    gl.disable(gl.SCISSOR_TEST)

    // 1. the backdrop into level 0
    let pr = this.progBackdrop
    gl.useProgram(pr.p)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.l0.fbo)
    gl.viewport(0, 0, w, h)
    gl.uniform2f(pr.u.u_res, w, h)
    gl.uniform1f(pr.u.u_dpr, dpr)
    gl.uniform1f(pr.u.u_time, time)
    gl.uniform1f(pr.u.u_scroll, scroll)
    gl.uniform1f(pr.u.u_dim, this.dim)
    gl.uniform1i(pr.u.u_scene, Math.max(0, SCENES.indexOf(this.scene)))
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.typeTex)
    gl.uniform1i(pr.u.u_type, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // 2. the blur pyramid: each level is a separable gaussian of the one above
    pr = this.progBlur
    gl.useProgram(pr.p)
    gl.uniform1i(pr.u.u_src, 0)
    let src = this.l0
    for (let i = 0; i < 3; i++) {
      const lvl = this.levels[i]
      const tmp = this.temps[i]
      const widen = 1.5
      gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo)
      gl.viewport(0, 0, tmp.w, tmp.h)
      gl.bindTexture(gl.TEXTURE_2D, src.tex)
      gl.uniform2f(pr.u.u_dir, widen / tmp.w, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, lvl.fbo)
      gl.bindTexture(gl.TEXTURE_2D, tmp.tex)
      gl.uniform2f(pr.u.u_dir, 0, widen / lvl.h)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      src = lvl
    }

    // 3. the backdrop to the screen
    pr = this.progBlit
    gl.useProgram(pr.p)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    gl.bindTexture(gl.TEXTURE_2D, this.l0.tex)
    gl.uniform1i(pr.u.u_src, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // 4. the glass groups
    const groups = this.collect()
    if (!groups.length) return
    pr = this.progGlass
    gl.useProgram(pr.p)
    const texs = [this.l0, ...this.levels]
    texs.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.uniform1i(pr.u[`u_l${i}`], i)
    })
    gl.uniform4f(pr.u.u_sigma, ...LEVEL_SIGMA.map((s) => s * dpr))
    gl.uniform2f(pr.u.u_res, w, h)
    gl.uniform1f(pr.u.u_dpr, dpr)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.enable(gl.SCISSOR_TEST)

    for (const g of groups) {
      const p = this.params(g.variant)
      const rect = new Float32Array(MAX_MEMBERS * 4)
      const rad = new Float32Array(MAX_MEMBERS)
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      g.members.forEach((m, i) => {
        const cx = (m.x + m.w / 2) * dpr
        const cy = h - (m.y + m.h / 2) * dpr
        rect.set([cx, cy, (m.w / 2) * dpr, (m.h / 2) * dpr], i * 4)
        rad[i] = m.r * dpr
        minX = Math.min(minX, m.x)
        minY = Math.min(minY, m.y)
        maxX = Math.max(maxX, m.x + m.w)
        maxY = Math.max(maxY, m.y + m.h)
      })
      const sigma = p.shadow > 0 ? 14 : 0
      const mx = sigma * 3.2 + g.spacing + 4
      const sx = Math.max(0, Math.floor((minX - mx) * dpr))
      const sy = Math.max(0, Math.floor(h - (maxY + mx + 14) * dpr))
      const ex = Math.min(w, Math.ceil((maxX + mx) * dpr))
      const ey = Math.min(h, Math.ceil(h - (minY - mx) * dpr))
      if (ex <= sx || ey <= sy) continue
      gl.scissor(sx, sy, ex - sx, ey - sy)
      gl.uniform1f(pr.u.u_count, g.members.length)
      gl.uniform1f(pr.u.u_spacing, g.spacing * dpr)
      gl.uniform4fv(pr.u.u_rect, rect)
      gl.uniform1fv(pr.u.u_rad, rad)
      gl.uniform1f(pr.u.u_blur, p.blur * dpr)
      gl.uniform1f(pr.u.u_refract, p.refract * dpr)
      gl.uniform1f(pr.u.u_zone, p.zone * dpr)
      gl.uniform1f(pr.u.u_exp, p.exp)
      gl.uniform1f(pr.u.u_chroma, p.chroma)
      gl.uniform4f(pr.u.u_tint, 1, 1, 1, p.tint)
      gl.uniform1f(pr.u.u_sat, p.sat)
      gl.uniform1f(pr.u.u_lift, p.lift)
      gl.uniform1f(pr.u.u_rimK, p.rim)
      const a = (p.light * Math.PI) / 180
      gl.uniform2f(pr.u.u_light, Math.cos(a), Math.sin(a))
      gl.uniform3f(pr.u.u_shadow, 14 * dpr, 9 * dpr, p.shadow)
      gl.uniform1f(pr.u.u_opacity, g.opacity)
      gl.uniform1f(pr.u.u_dark, 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
    gl.activeTexture(gl.TEXTURE0)
  }
}
