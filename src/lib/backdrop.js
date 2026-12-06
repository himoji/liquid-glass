// What the glass sees. A browser page can't read its own pixels, so the backdrop is rebuilt each frame from what the
// page marks: every element with `data-glass-backdrop` is drawn at its live on-screen box into a viewport-sized 2D
// canvas, which the renderer then refracts. That is what makes glass "stick": scroll, layout and animation move the
// sources and the glass sees them move. (glisse does the same on WebKit with `data-glisse-backdrop`.)
//
//   <img data-glass-backdrop>, <video data-glass-backdrop>, <canvas data-glass-backdrop>  drawn as they are (object-fit)
//   <div data-glass-backdrop>        its background colour / background-image / border radius
//   <h1 data-glass-backdrop="text">  its text, word by word, in its own font and colour
// The page background (body, then html) fills everything else.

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

function opaque(c) {
  return c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c)
}

export class BackdropCompositor {
  constructor() {
    this.canvas = document.createElement('canvas')
    this.ctx = this.canvas.getContext('2d')
    this.sig = ''
    this.words = new WeakMap()
  }

  /** Redraw if anything moved. Returns true when the canvas changed. */
  update(dpr, fixed) {
    const W = Math.max(2, Math.round(innerWidth * dpr)), H = Math.max(2, Math.round(innerHeight * dpr))
    const els = [...document.querySelectorAll('[data-glass-backdrop]')]
    const items = []
    let live = false
    let sig = `${W}x${H}|${fixed ? 1 : 0}`
    for (const el of els) {
      const r = el.getBoundingClientRect()
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth || r.width < 1) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue
      if (el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) live = true
      if (el instanceof HTMLImageElement && !el.complete) continue
      items.push({ el, r, cs })
      sig += `|${r.left.toFixed(1)},${r.top.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)},${cs.opacity},${cs.backgroundColor},${cs.color}`
    }
    const bg = [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor).find(opaque) || 'rgb(255,255,255)'
    sig += bg
    if (!live && !(fixed instanceof HTMLVideoElement || fixed instanceof HTMLCanvasElement) && sig === this.sig) return false
    this.sig = sig

    const c = this.canvas, g = this.ctx
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.globalAlpha = 1
    g.fillStyle = bg
    g.fillRect(0, 0, innerWidth, innerHeight)
    if (fixed) {
      const sw = fixed.videoWidth || fixed.naturalWidth || fixed.width, sh = fixed.videoHeight || fixed.naturalHeight || fixed.height
      g.drawImage(fixed, ...fitRect('cover', sw, sh, { left: 0, top: 0, width: innerWidth, height: innerHeight }))
    }
    for (const { el, r, cs } of items) this._draw(g, el, r, cs)
    return true
  }

  _draw(g, el, r, cs) {
    g.save()
    g.globalAlpha = parseFloat(cs.opacity)
    const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2)
    if (rad > 0 || cs.overflow !== 'visible') {
      g.beginPath()
      g.roundRect(r.left, r.top, r.width, r.height, rad)
      g.clip()
    }
    const mode = el.dataset.glassBackdrop
    if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) {
      const sw = el.videoWidth || el.naturalWidth || el.width, sh = el.videoHeight || el.naturalHeight || el.height
      if (sw && sh) g.drawImage(el, ...fitRect(cs.objectFit || 'fill', sw, sh, r))
    } else {
      if (opaque(cs.backgroundColor)) {
        g.fillStyle = cs.backgroundColor
        g.fillRect(r.left, r.top, r.width, r.height)
      }
      const url = cs.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1]
      const im = url && cssImage(url)
      if (im) g.drawImage(im, ...fitRect(cs.backgroundSize === 'contain' ? 'contain' : 'cover', im.naturalWidth, im.naturalHeight, r))
      if (mode === 'text') this._text(g, el, cs)
    }
    g.restore()
  }

  // Each word at its laid-out box: a Range per word, so wrapping, alignment and scroll all come for free.
  _text(g, el, cs) {
    let words = this.words.get(el)
    if (!words || words.text !== el.textContent) {
      words = []
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n && words.length < 800; n = walk.nextNode()) {
        const re = /\S+/g
        for (let m = re.exec(n.data); m; m = re.exec(n.data)) {
          const range = document.createRange()
          range.setStart(n, m.index)
          range.setEnd(n, m.index + m[0].length)
          words.push({ range, word: m[0], node: n })
        }
      }
      words.text = el.textContent
      this.words.set(el, words)
    }
    g.textBaseline = 'alphabetic'
    let last = null
    for (const w of words) {
      const pe = w.node.parentElement
      if (pe !== last) {
        const s = pe === el ? cs : getComputedStyle(pe)
        g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
        g.fillStyle = s.color
        if ('letterSpacing' in g) g.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing
        last = pe
      }
      const b = w.range.getBoundingClientRect()
      if (b.bottom < 0 || b.top > innerHeight) continue
      const m = g.measureText(w.word)
      // baseline: centre the font's ascent+descent in the line box the browser laid out
      const asc = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent, desc = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent
      g.fillText(w.word, b.left, b.top + (b.height - (asc + desc)) / 2 + asc)
    }
  }
}
