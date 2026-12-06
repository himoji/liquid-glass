// What the glass sees. A browser page can't read its own pixels, so the backdrop is rebuilt from what the page marks:
// every element with `data-glass-backdrop` is drawn at its live on-screen box into the renderer's base texture, which the
// renderer then blurs and refracts. That is what makes glass "stick": scroll, layout and animation move the sources and
// the glass sees them move. (glisse does the same on WebKit with `data-glisse-backdrop`.)
//
//   <img data-glass-backdrop>, <video data-glass-backdrop>, <canvas data-glass-backdrop>  drawn as they are (object-fit)
//   <div data-glass-backdrop>        its background colour / background-image / border radius
//   <h1 data-glass-backdrop="text">  its text, word by word, in its own font and colour
// The page background (body, then html) fills everything else.
//
// It is composed on the GPU: each source is one textured or flat rounded quad, drawn straight into the renderer's base
// level. There is no intermediate 2D canvas to read back, which matters most in WebKit, where uploading a viewport-sized
// canvas to a texture costs ~20 ms a frame. Images upload once, text is drawn once per change into a small canvas, and a
// moving source costs a quad.
import { program } from './glass-engine.js'

const VERT = `#version 300 es
uniform vec4 u_quad;  // where to draw: x, y, w, h in CSS px, origin top left
uniform vec2 u_view;  // viewport in CSS px
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = u_quad.xy + c * u_quad.zw;
  gl_Position = vec4(p.x / u_view.x * 2.0 - 1.0, 1.0 - p.y / u_view.y * 2.0, 0.0, 1.0);
}`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 u_view;
uniform float u_dpr;
uniform vec4 u_box;    // clip box: x, y, w, h (CSS px)
uniform float u_rad;   // its corner radius (CSS px)
uniform float u_clip;  // 1: clip to the rounded box
uniform vec4 u_tex;    // where the texture lands: x, y, w, h (CSS px); w = 0 draws u_col instead
uniform vec4 u_col;    // flat colour, straight alpha
uniform float u_alpha; // the element's opacity
uniform sampler2D u_img;
out vec4 o;
void main() {
  vec2 p = vec2(gl_FragCoord.x / u_dpr, u_view.y - gl_FragCoord.y / u_dpr);
  float cov = 1.0;
  if (u_clip > 0.5) {
    vec2 h = u_box.zw * 0.5;
    vec2 q = abs(p - u_box.xy - h) - h + u_rad;
    float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - u_rad;
    cov = clamp(0.5 - d * u_dpr, 0.0, 1.0);
  }
  vec4 c = u_col;
  if (u_tex.z > 0.0) {
    vec2 uv = (p - u_tex.xy) / u_tex.zw;
    c = texture(u_img, uv);
    c.a *= step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  }
  float a = c.a * cov * u_alpha;
  o = vec4(c.rgb * a, a);
}`

const TEXT_PAD = 16 // CSS px of room around a text box for glyphs that overhang it
const MAX_TEXT = 4096 // device px, longest side of a text canvas

const imageCache = new Map()
function cssImage(url) {
  let im = imageCache.get(url)
  if (!im) {
    im = new Image()
    im.crossOrigin = 'anonymous'
    im.src = url
    imageCache.set(url, im)
  }
  return im.complete && im.naturalWidth ? im : null
}

function fitRect(fit, sw, sh, r) {
  if (fit === 'fill' || !sw || !sh) return [r.left, r.top, r.width, r.height]
  const s = fit === 'contain' ? Math.min(r.width / sw, r.height / sh) : Math.max(r.width / sw, r.height / sh)
  const w = sw * s, h = sh * s
  return [r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h]
}

const isMedia = (el) => el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement
const mediaSize = (el) => [el.videoWidth || el.naturalWidth || el.width, el.videoHeight || el.naturalHeight || el.height]

export class BackdropCompositor {
  /** `renderer`: the GlassRenderer whose base level this draws into (it calls paint() when the backdrop is stale). */
  constructor(renderer) {
    this.r = renderer
    this.sig = ''
    this.items = []
    this.bg = [1, 1, 1, 1]
    this.fixed = null
    this.dpr = 1
    this.textures = new Map() // element or image -> { tex, key }
    this.texts = new Map() // element -> { canvas, ctx, tex, key, pad }
    this.colors = new Map() // css colour -> [r, g, b, a] in 0..1
    this.px = null
  }

  /** Any CSS colour (rgb, hsl, oklch, color-mix…) as straight RGBA in 0..1, via a 1x1 canvas. */
  _color(css) {
    let c = this.colors.get(css)
    if (c) return c
    // the common case, rgb() / rgba(): exact (the canvas round trip rounds a translucent colour to 8 bits)
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/.exec(css)
    if (m) {
      c = [m[1] / 255, m[2] / 255, m[3] / 255, m[4] == null ? 1 : m[5] ? m[4] / 100 : +m[4]]
      this.colors.set(css, c)
      return c
    }
    if (!this.px) this.px = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const g = this.px
    g.canvas.width = g.canvas.height = 1
    g.clearRect(0, 0, 1, 1)
    g.fillStyle = css
    g.fillRect(0, 0, 1, 1)
    const d = g.getImageData(0, 0, 1, 1).data
    const a = d[3] / 255 // getImageData is straight alpha already
    c = [d[0] / 255, d[1] / 255, d[2] / 255, a]
    this.colors.set(css, c)
    return c
  }

  /** Scan the page; true when anything the glass can see has changed since the last paint. */
  update(dpr, fixed) {
    const W = Math.max(2, Math.round(innerWidth * dpr)), H = Math.max(2, Math.round(innerHeight * dpr))
    const items = []
    let live = false
    let sig = `${W}x${H}|${dpr}|${fixed ? 1 : 0}`
    for (const el of document.querySelectorAll('[data-glass-backdrop]')) {
      const r = el.getBoundingClientRect()
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth || r.width < 1) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue
      if (el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) live = true
      if (el instanceof HTMLImageElement && !el.complete) continue
      items.push({ el, r, cs })
      sig += `|${r.left.toFixed(1)},${r.top.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)},${cs.opacity},${cs.backgroundColor},${cs.color}`
    }
    const bgCss = [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor).find((c) => this._color(c)[3] > 0)
    sig += bgCss
    for (const url of imageCache.keys()) sig += imageCache.get(url).complete ? 'i' : 'o' // a css image arriving repaints
    this.prune()
    if (!live && !(fixed instanceof HTMLVideoElement || fixed instanceof HTMLCanvasElement) && sig === this.sig) return false
    this.sig = sig
    this.items = items
    this.fixed = fixed || null
    this.dpr = dpr
    this.bg = bgCss ? this._color(bgCss) : [1, 1, 1, 1]
    return true
  }

  /** Free the textures of sources that left the page. */
  prune() {
    const gl = this.r.gl
    for (const [k, t] of this.textures) if (t.own && !k.isConnected) { gl.deleteTexture(t.tex); this.textures.delete(k) }
    for (const [k, t] of this.texts) if (!k.isConnected) { gl.deleteTexture(t.tex); this.texts.delete(k) }
  }

  _init() {
    const gl = this.r.gl
    this.prog = program(gl, FRAG, VERT)
    this.vao = gl.createVertexArray() // no attributes: the quad comes from gl_VertexID
    this.blank = gl.createTexture() // bound for flat fills, which don't sample
    gl.bindTexture(gl.TEXTURE_2D, this.blank)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  }

  _texture(key, own) {
    const gl = this.r.gl
    let t = this.textures.get(key)
    if (!t) {
      t = { tex: gl.createTexture(), key: null, own } // own: the element is in the page, so its texture goes when it does
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      this.textures.set(key, t)
    }
    return t
  }

  /** Upload an <img>, <video> or <canvas> once (images) or every paint (video, canvas). Null when it can't be read. */
  _source(el, own = false) {
    const gl = this.r.gl
    const t = this._texture(el, own)
    const still = el instanceof HTMLImageElement
    const key = still ? el.currentSrc || el.src : null
    gl.bindTexture(gl.TEXTURE_2D, t.tex)
    if (still && t.key === key) return t
    if (!mediaSize(el)[0]) return null
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el)
    } catch (e) {
      return null // a cross-origin image without CORS can't be read, here or in a 2D canvas
    }
    if (still) {
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      t.key = key
    } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return t
  }

  /** Draw one quad. `box` clips (rounded by `rad`) when `clip`; `tex` places a bound texture, else `col` fills. */
  _quad({ box, rad = 0, clip, tex = null, col = null, alpha, quad }) {
    const gl = this.r.gl, u = this.prog.u
    gl.uniform4f(u.u_box, box[0], box[1], box[2], box[3])
    gl.uniform1f(u.u_rad, rad)
    gl.uniform1f(u.u_clip, clip ? 1 : 0)
    if (tex) gl.uniform4f(u.u_tex, tex[0], tex[1], tex[2], tex[3])
    else { gl.uniform4f(u.u_tex, 0, 0, 0, 0); gl.bindTexture(gl.TEXTURE_2D, this.blank) }
    gl.uniform4f(u.u_col, col ? col[0] : 0, col ? col[1] : 0, col ? col[2] : 0, col ? col[3] : 0)
    gl.uniform1f(u.u_alpha, alpha)
    const q = quad || (clip ? [box[0] - 1, box[1] - 1, box[2] + 2, box[3] + 2] : tex)
    gl.uniform4f(u.u_quad, q[0], q[1], q[2], q[3])
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** Each word at its laid-out box, drawn once into a small canvas that is re-drawn only when the text or its box changes. */
  _text(el, r, cs) {
    const gl = this.r.gl
    const dpr = this.dpr
    const w = r.width + 2 * TEXT_PAD, h = r.height + 2 * TEXT_PAD
    const key = `${el.textContent}|${r.width.toFixed(1)}x${r.height.toFixed(1)}|${cs.font}|${cs.color}|${cs.letterSpacing}|${cs.textAlign}|${dpr}`
    let t = this.texts.get(el)
    if (!t) {
      const canvas = document.createElement('canvas')
      const tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      t = { canvas, ctx: canvas.getContext('2d'), tex, key: null }
      this.texts.set(el, t)
    }
    gl.bindTexture(gl.TEXTURE_2D, t.tex)
    if (t.key === key) return [r.left - TEXT_PAD, r.top - TEXT_PAD, w, h]
    t.key = key
    const sc = Math.min(dpr, MAX_TEXT / Math.max(w, h))
    const g = t.ctx
    t.canvas.width = Math.max(1, Math.ceil(w * sc))
    t.canvas.height = Math.max(1, Math.ceil(h * sc))
    g.setTransform(sc, 0, 0, sc, 0, 0)
    g.textBaseline = 'alphabetic'
    let last = null
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let count = 0
    const range = document.createRange()
    for (let n = walk.nextNode(); n && count < 800; n = walk.nextNode()) {
      const pe = n.parentElement
      if (pe !== last) {
        const s = pe === el ? cs : getComputedStyle(pe)
        g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
        g.fillStyle = s.color
        if ('letterSpacing' in g) g.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing
        last = pe
      }
      const re = /\S+/g
      for (let m = re.exec(n.data); m && count < 800; m = re.exec(n.data), count++) {
        range.setStart(n, m.index)
        range.setEnd(n, m.index + m[0].length)
        const b = range.getBoundingClientRect()
        const mt = g.measureText(m[0])
        // baseline: centre the font's ascent+descent in the line box the browser laid out
        const asc = mt.fontBoundingBoxAscent ?? mt.actualBoundingBoxAscent, desc = mt.fontBoundingBoxDescent ?? mt.actualBoundingBoxDescent
        g.fillText(m[0], b.left - r.left + TEXT_PAD, b.top - r.top + TEXT_PAD + (b.height - (asc + desc)) / 2 + asc)
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, t.canvas)
    return [r.left - TEXT_PAD, r.top - TEXT_PAD, w, h]
  }

  /** Draw everything into `fbo` (w x h device px). Called by the renderer when update() said something changed. */
  paint(fbo, w, h) {
    const gl = this.r.gl
    if (!this.prog) this._init()
    const { dpr } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.viewport(0, 0, w, h)
    gl.disable(gl.SCISSOR_TEST)
    gl.clearColor(this.bg[0] * this.bg[3], this.bg[1] * this.bg[3], this.bg[2] * this.bg[3], 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(this.prog.p)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(this.prog.u.u_img, 0)
    gl.uniform2f(this.prog.u.u_view, w / dpr, h / dpr)
    gl.uniform1f(this.prog.u.u_dpr, dpr)

    const view = { left: 0, top: 0, width: w / dpr, height: h / dpr }
    const fx = this.fixed
    if (fx) {
      const t = this._source(fx)
      if (t) {
        const [sw, sh] = mediaSize(fx)
        this._quad({ box: [0, 0, view.width, view.height], clip: false, tex: fitRect('cover', sw, sh, view), alpha: 1, quad: [0, 0, view.width, view.height] })
      }
    }
    for (const { el, r, cs } of this.items) this._item(el, r, cs)

    gl.disable(gl.BLEND)
    gl.bindVertexArray(this.r.vao)
  }

  _item(el, r, cs) {
    const alpha = parseFloat(cs.opacity)
    const box = [r.left, r.top, r.width, r.height]
    const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2)
    if (isMedia(el)) {
      const t = this._source(el, true)
      if (t) this._quad({ box, rad, clip: true, tex: fitRect(cs.objectFit || 'fill', ...mediaSize(el), r), alpha })
      return
    }
    const col = this._color(cs.backgroundColor)
    if (col[3] > 0) this._quad({ box, rad, clip: true, col, alpha })
    const url = cs.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1]
    const im = url && cssImage(url)
    if (im) {
      const t = this._source(im)
      if (t) this._quad({ box, rad, clip: true, tex: fitRect(cs.backgroundSize === 'contain' ? 'contain' : 'cover', im.naturalWidth, im.naturalHeight, r), alpha })
    }
    if (el.dataset.glassBackdrop === 'text') {
      const tex = this._text(el, r, cs)
      this._quad({ box, rad, clip: rad > 0 || cs.overflow !== 'visible', tex, col: null, alpha, quad: tex })
    }
  }
}
