// Comparison harness: renders one glass capsule over a backdrop image, with either the v1 renderer ("before",
// src/v1) or the fitted engine ("after", src/lib). Same geometry as the native capture app (bench/native/GlassRef.swift),
// read from bench/geometry.json.
// Also exposes an in-page scorer so the parameter fit runs without round-tripping PNGs.
import { LiquidGlass as BeforeGlass, PRESETS as BEFORE_PRESETS } from '../../src/v1/liquid-glass.js'
import { GlassRenderer, PRESETS, flatten, unflatten } from '../../src/lib/glass-engine.js'
import geo from '../geometry.json'

const { GW, GH, GR } = geo
export const positions = geo.positions.map(([x, y]) => ({ x, y }))
document.documentElement.style.cssText = `width:${geo.W}px;height:${geo.H}px`
document.getElementById('c').style.cssText = `width:${geo.W}px;height:${geo.H}px`

const q = new URLSearchParams(location.search)
const impl = q.get('impl') || 'after'
const variant = q.get('variant') || 'regular'
const scheme = q.get('scheme') || 'dark'

const canvas = document.getElementById('c')
const el = document.getElementById('glass')
Object.assign(el.style, { width: GW + 'px', height: GH + 'px', borderRadius: GR + 'px' })
el.dataset.variant = variant
el.dataset.scheme = scheme

function loadImg(src) {
  return new Promise((res, rej) => {
    const im = new Image()
    im.onload = () => res(im)
    im.onerror = rej
    im.src = src
  })
}

let r
function place(i) {
  const p = positions[i]
  el.style.left = p.x - GW / 2 + 'px'
  el.style.top = p.y - GH / 2 + 'px'
}

async function setBg(src) {
  const im = await loadImg(src)
  if (impl === 'before') r.setBackdropImage(im)
  else r.setBackdrop(im)
}

function draw() {
  if (impl === 'before') r.render(0, 0)
  else r.render()
}

window.harness = {
  async init(bg) {
    if (impl === 'before') {
      r = new BeforeGlass(canvas, { preset: variant })
      // the repo has no scheme switch: same preset for light and dark
    } else {
      r = new GlassRenderer(canvas, { scheme, dpr: 2, preserve: true })
    }
    await setBg(bg)
    place(0)
    draw()
    return true
  },
  setBg,
  frame(i) { place(i); draw() },
  // ---- fitting support (after only) ----
  refs: {},
  gradWeight: 0,
  async loadRef(key, src) {
    const im = await loadImg(src)
    const c = document.createElement('canvas')
    c.width = im.width; c.height = im.height
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(im, 0, 0)
    this.refs[key] = g.getImageData(0, 0, c.width, c.height).data
    return [im.width, im.height]
  },
  getParams() { return flatten(r.params(variant, scheme)) },
  setParams(fl) { r.overrides[variant] = unflatten({ ...flatten(r.params(variant, scheme)), ...fl }) },
  /** Mean abs error (0..255) over the glass box + margin for frame i against ref key (device px, sRGB). */
  score(i, key, margin = 24, stride = 2) {
    place(i); draw()
    const gl = canvas.getContext('webgl2')
    const p = positions[i]
    const S = 2
    const x0 = Math.round((p.x - GW / 2 - margin) * S), y0 = Math.round((p.y - GH / 2 - margin) * S)
    const w = Math.round((GW + 2 * margin) * S), h = Math.round((GH + 2 * margin) * S)
    const buf = new Uint8Array(w * h * 4)
    gl.readPixels(x0, canvas.height - y0 - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf)
    const ref = this.refs[key]
    const RW = geo.W * 2
    // colour error + structure error (difference of 4-px gradients in x and y), both mean abs per channel
    let sum = 0, gsum = 0, n = 0
    const G = 4
    for (let y = 0; y < h - G; y += stride) {
      const ry = y0 + y
      const by = h - 1 - y // readPixels is bottom-up
      for (let x = 0; x < w - G; x += stride) {
        const bi = (by * w + x) * 4, ri = (ry * RW + x0 + x) * 4
        const bx = bi + G * 4, rx = ri + G * 4, bY = bi - G * w * 4, rY = ri + G * RW * 4
        for (let c = 0; c < 3; c++) {
          sum += Math.abs(buf[bi + c] - ref[ri + c])
          gsum += Math.abs((buf[bx + c] - buf[bi + c]) - (ref[rx + c] - ref[ri + c]))
          gsum += Math.abs((buf[bY + c] - buf[bi + c]) - (ref[rY + c] - ref[ri + c]))
        }
        n += 3
      }
    }
    return sum / n + this.gradWeight * gsum / n
  },
  presets: { before: BEFORE_PRESETS, after: PRESETS },
}
