// Liquid glass, modelled on Apple's QuartzCore `glass_background_sdf` pass.
//
// The structure follows what QuartzCore ships (default.metallib entry points, CAFilter glassBackground inputs):
//   backdrop -> mip blur -> SDF refraction (an inner and an outer quarter-circle band, mixed by a depth ramp, read along
//   the outward normal) -> chromatic aberration -> face colour matrix (black / white / saturation / fill) -> key + fill
//   rim highlight -> outer shadow.
// Every number below is a fitted value: the presets were fitted against native SwiftUI .glassEffect() captures on
// macOS 27.3 (see compare/), the band model and iOS starting values come from tilesim's decoded glass_background_sdf.
//
// Any element with `data-glass` becomes a surface; elements sharing `data-group` merge with a smooth union.

// Fitted against native SwiftUI .glassEffect() captures (macOS 27.3, Liquid Glass set to Clear): tools/fit.mjs writes
// out/fit-*.json, baked here. clear/light reuses clear/dark (not captured). Shadow is set by eye: the fit's crop is too
// tight to see it.
import FITTED from './fitted-presets.json'
export const PRESETS = FITTED

export const PARAM_KEYS = [
  'innerAmt', 'innerH', 'outerAmt', 'outerH', 'mixLo', 'mixHi', 'mixOp', 'blur', 'blurEdge', 'chroma',
  'white', 'black', 'sat', 'fillA', 'fillL', 'hlAmt', 'hlH', 'hlLevel', 'hlAngle', 'shadow', 'shadowR', 'shadowY',
]

const MAX_MEMBERS = 8
const LEVELS = 6 // mip chain of the backdrop: level i has sigma ~ 2^i device px

const VERT = `#version 300 es
in vec2 a;
out vec2 v_uv;
void main() { v_uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`

const IMAGE_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_src;
void main() { o = vec4(texture(u_src, vec2(v_uv.x, 1.0 - v_uv.y)).rgb, 1.0); }`

// one 9-tap separable gaussian (sigma ~ 1 texel of the destination) after a 2x downsample
const DOWN_FRAG = `#version 300 es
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
uniform sampler2D u_l[${LEVELS}];
uniform vec2 u_res;
uniform float u_dpr;
uniform float u_count;
uniform float u_spacing;
uniform vec4 u_rect[${MAX_MEMBERS}];
uniform float u_rad[${MAX_MEMBERS}];
uniform vec4 u_bands;   // inner amount, inner height, outer amount, outer height   (device px)
uniform vec3 u_mix;     // ramp lo, ramp hi (device px, negative = inside), outer opacity
uniform vec3 u_blur;    // interior blur sigma (device px), edge factor, chroma
uniform vec4 u_cm;      // white, black, saturation, -
uniform vec4 u_fill;    // fill rgb, alpha
uniform vec4 u_hl;      // amount, band height (device px), level, -
uniform vec2 u_hlDir;   // fill lobe direction (GL space, y up); key lobe is opposite
uniform vec3 u_shadow;  // opacity, radius (device px), y offset (device px)
uniform vec2 u_contour; // outer hairline: opacity, width (device px). Apple's ring_shadow: 1 device px, ~0.13
uniform vec2 u_press;   // pointer (device px, GL space), press amount
uniform float u_glow;   // press glow: tilesim's interactive highlight (light 0.7, dark 0.409), times the press amount
uniform float u_opacity;
uniform float u_radial;
uniform vec2 u_lens;
uniform vec3 u_curve;    // luminance curve L' = k0 + k1 L + k2 L^2
uniform vec2 u_chromaL;  // chroma gain s0 + s1 L     // lens minification at the rim: strength, band height (px)  // 0 = Apple's edge normal, 1 = elliptical radial direction

float sdRR(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}
// Apple's normal: outward from the corner centre in a corner, the nearest edge's axis on the flats; never zero
vec2 nRR(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  if (q.x > 0.0 && q.y > 0.0) return normalize(q) * s;
  return q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);
}

struct F { float d; vec2 n; vec2 c; vec2 q; };  // q: position relative to the member centre (px)  // c: elliptical radial direction (lens-like), from the member centre
F field(vec2 p) {
  F f;
  vec2 q0 = p - u_rect[0].xy;
  f.d = sdRR(q0, u_rect[0].zw, u_rad[0]);
  f.n = nRR(q0, u_rect[0].zw, u_rad[0]);
  f.c = q0 / u_rect[0].zw;
  f.q = q0;
  for (int i = 1; i < ${MAX_MEMBERS}; i++) {
    if (float(i) >= u_count) break;
    vec2 q = p - u_rect[i].xy;
    float di = sdRR(q, u_rect[i].zw, u_rad[i]);
    vec2 ni = nRR(q, u_rect[i].zw, u_rad[i]);
    float k = max(u_spacing * (1.0 - dot(f.n, ni)) * 0.5, 0.0001);
    float h = clamp(0.5 + 0.5 * (di - f.d) / k, 0.0, 1.0);
    f.d = mix(di, f.d, h) - k * h * (1.0 - h);
    vec2 m = mix(ni, f.n, h);
    f.n = length(m) > 0.001 ? normalize(m) : f.n;
    f.c = mix(q / u_rect[i].zw, f.c, h);
    f.q = mix(q, f.q, h);
  }
  return f;
}

vec3 lv(int i, vec2 uv) {
  if (i == 0) return texture(u_l[0], uv).rgb;
  if (i == 1) return texture(u_l[1], uv).rgb;
  if (i == 2) return texture(u_l[2], uv).rgb;
  if (i == 3) return texture(u_l[3], uv).rgb;
  if (i == 4) return texture(u_l[4], uv).rgb;
  return texture(u_l[5], uv).rgb;
}
// continuous blur: level i has sigma ~ 2^i device px (0 = sharp); interpolate between the two nearest levels
vec3 blurred(vec2 p, float sigma) {
  vec2 uv = clamp(p / u_res, vec2(0.0), vec2(1.0));
  float lod = sigma <= 1.0 ? sigma : 1.0 + log2(sigma);
  lod = clamp(lod, 0.0, ${LEVELS - 1}.0);
  int lo = int(floor(lod));
  int hi = min(lo + 1, ${LEVELS - 1});
  return mix(lv(lo, uv), lv(hi, uv), fract(lod));
}

// Apple's band: amount at the edge, a quarter circle down to zero at the band's height
float band(float d, float a, float h) {
  float t = clamp(-d / max(h, 0.001), 0.0, 1.0);
  return a * (1.0 - sqrt(max((2.0 - t) * t, 0.0)));
}

void main() {
  vec2 p = gl_FragCoord.xy;
  F f = field(p);
  // edge coverage antialiased over one device pixel: the native edge is crisp at device resolution
  float cov = clamp(0.5 - f.d, 0.0, 1.0);
  // the hairline just outside the edge: coverage of [0, width] by this pixel, darkens what is behind
  float ring = u_contour.x * clamp(min(f.d + 0.5, u_contour.y - f.d + 0.5), 0.0, 1.0) * step(0.0, f.d + 0.5);

  // outer shadow
  float sa = 0.0;
  if (u_shadow.x > 0.0) {
    F fs = field(p + vec2(0.0, u_shadow.z));
    sa = (1.0 - smoothstep(-u_shadow.y * 0.6, u_shadow.y, fs.d)) * u_shadow.x;
  }
  sa = 1.0 - (1.0 - sa) * (1.0 - ring);
  if (cov <= 0.0) { o = vec4(0.0, 0.0, 0.0, sa * u_opacity); return; }

  // refraction: inner band mixed toward the outer band by the depth ramp, read along the outward normal
  float w = clamp((f.d - u_mix.x) / max(u_mix.y - u_mix.x, 0.0001), 0.0, 1.0) * u_mix.z;
  float disp = mix(band(f.d, u_bands.x, u_bands.y), band(f.d, u_bands.z, u_bands.w), w);
  // press: the surface swells toward the pointer
  vec2 rn = length(f.c) > 0.0001 ? normalize(f.c) : f.n;
  vec2 dir = normalize(mix(f.n, rn, u_radial) + 1e-5);
  vec2 off = dir * disp;
  // thick-lens rim: the rim sees a minified view, pulled toward the centre in proportion to the distance from it
  off -= f.q * band(f.d, u_lens.x, u_lens.y);
  off *= 1.0 + 0.25 * u_press.y;

  // blur: full sigma in the interior, blurEdge x sigma at the rim
  float depth = clamp(-f.d / max(u_bands.y, 1.0), 0.0, 1.0);
  float sigma = u_blur.x * mix(u_blur.y, 1.0, depth);

  vec3 col;
  float ch = u_blur.z;
  col.r = blurred(p + off * (1.0 + ch), sigma).r;
  col.g = blurred(p + off, sigma).g;
  col.b = blurred(p + off * (1.0 - ch), sigma).b;

  // face colour matrix: saturation about Rec.709 luma, then black + (white - black) * c, then the fill mixed in
  float L = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(L), col, u_cm.z);
  col = u_cm.y + (u_cm.x - u_cm.y) * col;
  col = mix(col, u_fill.rgb, u_fill.a);
  // vibrancy: a curve on luminance with luminance-dependent chroma (Apple's vibrant luminance curve)
  float L2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = (u_curve.x + u_curve.y * L2 + u_curve.z * L2 * L2) + (col - L2) * (u_chromaL.x + u_chromaL.y * L2);

  // key + fill rim highlight: a thin band, cosine lobes facing u_hlDir (fill) and its opposite (key)
  float r = clamp(1.0 + f.d / max(u_hl.y, 0.5), 0.0, 1.0);
  float radial = r * r * (3.0 - 2.0 * r);
  float lobes = max(dot(f.n, u_hlDir), 0.0) + max(dot(f.n, -u_hlDir), 0.0);
  float a = min(1.0, radial * lobes * u_hl.x * 2.0);
  col = mix(col, vec3(u_hl.z), a);

  col += u_glow * 0.18 * (1.0 - col) * (0.6 + 0.4 * radial);
  float alpha = cov + sa * (1.0 - cov);
  o = vec4(clamp(col, 0.0, 1.0) * cov, alpha) * u_opacity;
}`

function compile(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
  return s
}

export function program(gl, frag, vert = VERT) {
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert))
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag))
  gl.bindAttribLocation(p, 0, 'a')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)
    u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name)
  }
  return { p, u }
}

/** Flatten a preset (fill array) into the fit-friendly key list and back. */
export function flatten(pr) {
  const { fill, ...rest } = pr
  return { ...rest, fillA: fill[3], fillL: fill[0] }
}
export function unflatten(fl) {
  const { fillA, fillL, ...rest } = fl
  return { ...rest, fill: [fillL, fillL, fillL, fillA] }
}

// Size rules from tilesim's apple-glass-rules.ts (m = shorter side, pt). The presets were fitted on a 160 pt tall
// capsule, where every rule below is exactly 1, so smaller glass is scaled down the way UIKit scales it.
export function sizeScaled(p, variant, m) {
  const clear = variant === 'clear'
  const inA = (clear ? Math.min(60, m) : Math.min(60, 0.8 * m)) / 60
  const inH = (clear ? Math.min(20, 0.36 * m) : Math.min(20, 0.25 * m)) / 20
  const out = Math.min(1, m / 160)
  const blur = (clear ? 1 : Math.min(4, Math.max(4 / 3, (m + 8) / 42)) / 4) * (p.frost ?? 1)
  // user knobs on top of the fit: refraction scales both bands and the lens term, frost the blur, tint the fill alpha
  const k = p.refraction ?? 1
  if (p.tint != null) p = { ...p, fill: [...p.fill.slice(0, 3), p.tint] }
  return {
    ...p,
    lensK: (p.lensK ?? 0) * k,
    innerAmt: p.innerAmt * inA * k, innerH: p.innerH * inH, mixLo: p.mixLo * inH, mixHi: p.mixHi * inH,
    outerAmt: p.outerAmt * out * k, outerH: p.outerH * out, lensH: (p.lensH ?? 20) * out, blur: p.blur * blur,
  }
}

export class GlassRenderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas
    this.scheme = opts.scheme || 'dark'
    this.dprOverride = opts.dpr || null
    this.overrides = {}
    this.pointer = { x: -1e4, y: -1e4, press: 0 }
    this.ok = false
    this.groupCounter = 0
    // transparent: glass only, on a clear canvas (the React layer copies each glass out into its own element)
    this.transparent = !!opts.transparent
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: this.transparent, premultipliedAlpha: true, preserveDrawingBuffer: !!opts.preserve })
    if (!gl) return
    this.gl = gl
    this.progImage = program(gl, IMAGE_FRAG)
    this.progDown = program(gl, DOWN_FRAG)
    this.progBlit = program(gl, BLIT_FRAG)
    this.progGlass = program(gl, GLASS_FRAG)
    const vbo = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.srcTex = gl.createTexture()
    this.ok = true
  }

  /** Any TexImageSource: an <img>, <canvas>, <video> or ImageBitmap, drawn to cover the viewport. */
  setBackdrop(source, live = source instanceof HTMLVideoElement || source instanceof HTMLCanvasElement) {
    this.source = source
    this.live = live // re-upload every frame; otherwise only after markDirty()
    this.sourceDirty = true
  }
  markDirty() { this.sourceDirty = true }
  /** Something that draws the backdrop on the GPU: paint(fbo, w, h), called after markDirty(). Replaces setBackdrop(). */
  setPainter(painter) { this.painter = painter; this.sourceDirty = true }

  params(variant, scheme, minor = 160, extra) {
    const v = PRESETS[variant] ? variant : 'regular'
    return sizeScaled({ ...PRESETS[v][scheme || this.scheme], ...(this.overrides[v] || {}), ...(extra || {}) }, v, minor)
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
    const dpr = this.dprOverride || Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.max(2, Math.round(window.innerWidth * dpr))
    const h = Math.max(2, Math.round(window.innerHeight * dpr))
    if (this.w === w && this.h === h && this.dpr === dpr) return
    Object.assign(this, { w, h, dpr })
    this.mipsReady = false
    this.canvas.width = w
    this.canvas.height = h
    ;[...(this.levels || []), ...(this.temps || [])].forEach((t) => this._free(t))
    this.levels = [this._target(w, h)]
    this.temps = [null]
    for (let i = 1; i < LEVELS; i++) {
      this.levels.push(this._target(Math.max(2, w >> i), Math.max(2, h >> i)))
      this.temps.push(this._target(Math.max(2, w >> i), Math.max(2, h >> i)))
    }
    this.sourceDirty = true
  }

  /** Every [data-glass] element, grouped, in CSS px. */
  collect(root = document) {
    const groups = new Map()
    for (const el of root.querySelectorAll('[data-glass]')) {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      let op = 1
      for (let n = el, i = 0; n && n !== document.body && i < 6; n = n.parentElement, i++) op *= parseFloat(getComputedStyle(n).opacity)
      if (op < 0.01) continue
      const key = el.dataset.group || (el._lgId ||= `g${++this.groupCounter}`)
      let g = groups.get(key)
      if (!g) {
        g = { members: [], spacing: parseFloat(el.dataset.spacing) || 0, variant: el.dataset.variant || 'regular', scheme: el.dataset.scheme || null, opacity: op, press: parseFloat(el.dataset.press) || 0 }
        groups.set(key, g)
      }
      if (g.members.length >= MAX_MEMBERS) continue
      const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2)
      g.members.push({ x: r.left, y: r.top, w: r.width, h: r.height, r: radius })
    }
    return [...groups.values()]
  }

  _backdrop() {
    const gl = this.gl
    const { w, h } = this
    const fresh = this.painter ? this.sourceDirty : this.source && (this.sourceDirty || this.live)
    if (!fresh && this.mipsReady) return
    this.mipsReady = true
    if (this.painter) {
      this.painter.paint(this.levels[0].fbo, w, h)
      this.sourceDirty = false
      gl.bindVertexArray(this.vao)
    } else {
      if (fresh) {
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.source)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        this.sourceDirty = false
      }
      const pi = this.progImage
      gl.useProgram(pi.p)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.levels[0].fbo)
      gl.viewport(0, 0, w, h)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex)
      gl.uniform1i(pi.u.u_src, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.BLEND)
    gl.activeTexture(gl.TEXTURE0)
    // mip chain, each level a 2x downsample + gaussian of the previous one
    const pr = this.progDown
    gl.useProgram(pr.p)
    gl.uniform1i(pr.u.u_src, 0)
    for (let i = 1; i < LEVELS; i++) {
      const src = this.levels[i - 1]
      const tmp = this.temps[i]
      const dst = this.levels[i]
      gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo)
      gl.viewport(0, 0, tmp.w, tmp.h)
      gl.bindTexture(gl.TEXTURE_2D, src.tex)
      gl.uniform2f(pr.u.u_dir, 0.5 / tmp.w, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo)
      gl.bindTexture(gl.TEXTURE_2D, tmp.tex)
      gl.uniform2f(pr.u.u_dir, 0, 0.5 / dst.h)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
  }

  render(groups = this.collect()) {
    if (!this.ok) return
    const gl = this.gl
    this.resize()
    const { w, h, dpr } = this
    gl.disable(gl.BLEND)
    gl.disable(gl.SCISSOR_TEST)
    this._backdrop()

    let pr = this.progBlit
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    if (this.transparent) {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    } else {
      gl.useProgram(pr.p)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.levels[0].tex)
      gl.uniform1i(pr.u.u_src, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    if (!groups.length) return

    pr = this.progGlass
    gl.useProgram(pr.p)
    this.levels.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
    })
    gl.uniform1iv(pr.u.u_l, [...Array(LEVELS).keys()])
    gl.uniform2f(pr.u.u_res, w, h)
    gl.uniform1f(pr.u.u_dpr, dpr)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.enable(gl.SCISSOR_TEST)
    for (const g of groups) {
      const minor = Math.min(...g.members.map((m) => Math.min(m.w, m.h)))
      const p = this.params(g.variant, g.scheme, minor / (g.scale || 1), g.params)
      const rect = new Float32Array(MAX_MEMBERS * 4)
      const rad = new Float32Array(MAX_MEMBERS)
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      g.members.forEach((m, i) => {
        rect.set([(m.x + m.w / 2) * dpr, h - (m.y + m.h / 2) * dpr, (m.w / 2) * dpr, (m.h / 2) * dpr], i * 4)
        rad[i] = m.r * dpr
        minX = Math.min(minX, m.x); minY = Math.min(minY, m.y)
        maxX = Math.max(maxX, m.x + m.w); maxY = Math.max(maxY, m.y + m.h)
      })
      const mx = p.shadowR * 2 + Math.abs(p.shadowY) + g.spacing + 4
      const sx = Math.max(0, Math.floor((minX - mx) * dpr))
      const sy = Math.max(0, Math.floor(h - (maxY + mx) * dpr))
      const ex = Math.min(w, Math.ceil((maxX + mx) * dpr))
      const ey = Math.min(h, Math.ceil(h - (minY - mx) * dpr))
      if (ex <= sx || ey <= sy) continue
      gl.scissor(sx, sy, ex - sx, ey - sy)
      gl.uniform1f(pr.u.u_count, g.members.length)
      gl.uniform1f(pr.u.u_spacing, g.spacing * dpr)
      gl.uniform4fv(pr.u.u_rect, rect)
      gl.uniform1fv(pr.u.u_rad, rad)
      // amounts and heights scale with the shape: never deeper than ~0.45 of the short side
      const cap = (v) => Math.min(v, minor * 0.45)
      gl.uniform4f(pr.u.u_bands, p.innerAmt * dpr, cap(p.innerH) * dpr, p.outerAmt * dpr, cap(p.outerH) * dpr)
      gl.uniform3f(pr.u.u_mix, p.mixLo * dpr, p.mixHi * dpr, p.mixOp)
      gl.uniform3f(pr.u.u_blur, p.blur * dpr, p.blurEdge, p.chroma)
      gl.uniform4f(pr.u.u_cm, p.white, p.black, p.sat, 0)
      gl.uniform4f(pr.u.u_fill, p.fill[0], p.fill[1], p.fill[2], p.fill[3])
      gl.uniform4f(pr.u.u_hl, p.hlAmt, p.hlH * dpr, p.hlLevel, 0)
      const a = (p.hlAngle * Math.PI) / 180
      gl.uniform2f(pr.u.u_hlDir, Math.cos(a), Math.sin(a))
      gl.uniform3f(pr.u.u_shadow, p.shadow, p.shadowR * dpr, p.shadowY * dpr)
      gl.uniform2f(pr.u.u_contour, p.contour ?? 0.13, (p.contourW ?? 0.5) * dpr)
      gl.uniform2f(pr.u.u_press, 0, g.press)
      gl.uniform1f(pr.u.u_glow, (g.press || 0) * (p.glow ?? 0))
      gl.uniform1f(pr.u.u_opacity, g.opacity)
      gl.uniform1f(pr.u.u_radial, p.radial ?? 0)
      gl.uniform3f(pr.u.u_curve, p.k0 ?? 0, p.k1 ?? 1, p.k2 ?? 0)
      gl.uniform2f(pr.u.u_chromaL, p.s0 ?? 1, p.s1 ?? 0)
      gl.uniform2f(pr.u.u_lens, p.lensK ?? 0, cap(p.lensH ?? 20) * dpr)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
    gl.activeTexture(gl.TEXTURE0)
  }
}
