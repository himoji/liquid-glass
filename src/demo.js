import { LiquidGlass } from './liquid-glass.js'

const root = document.documentElement
const canvas = document.getElementById('gl')
const glass = new LiquidGlass(canvas)
root.classList.add(glass.ok ? 'gl-on' : 'gl-off')
document.body.classList.toggle('gl-off', !glass.ok)

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

// ---- dragging: a spring on scale, stretched by velocity, pressed on hold ----
const drags = new Map()
let active = null

function setup(el) {
  const s = { x: parseFloat(el.style.getPropertyValue('--x')) || 0, y: parseFloat(el.style.getPropertyValue('--y')) || 0, sx: 1, sy: 1, vx: 0, vy: 0, px: 0, py: 0, press: 0, dvx: 0, dvy: 0 }
  drags.set(el, s)
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId)
    active = el
    s.px = e.clientX - s.x
    s.py = e.clientY - s.y
    s.press = 1
  })
  el.addEventListener('pointermove', (e) => {
    if (active !== el) return
    const nx = e.clientX - s.px
    const ny = e.clientY - s.py
    s.dvx = nx - s.x
    s.dvy = ny - s.y
    s.x = nx
    s.y = ny
    el.style.setProperty('--x', `${nx}px`)
    el.style.setProperty('--y', `${ny}px`)
  })
  const up = () => { if (active === el) active = null; s.press = 0 }
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
}
document.querySelectorAll('[data-drag]').forEach(setup)

function spring() {
  for (const [el, s] of drags) {
    const speed = Math.hypot(s.dvx, s.dvy)
    const stretch = Math.min(speed * 0.006, 0.16)
    const horiz = Math.abs(s.dvx) >= Math.abs(s.dvy)
    const tx = (1 + s.press * 0.06) * (horiz ? 1 + stretch : 1 - stretch * 0.6)
    const ty = (1 + s.press * 0.06) * (horiz ? 1 - stretch * 0.6 : 1 + stretch)
    s.vx += (tx - s.sx) * 0.22
    s.vy += (ty - s.sy) * 0.22
    s.vx *= 0.72
    s.vy *= 0.72
    s.sx += s.vx
    s.sy += s.vy
    s.dvx *= 0.7
    s.dvy *= 0.7
    if (Math.abs(s.sx - 1) > 0.0005 || Math.abs(s.sy - 1) > 0.0005 || s.press) el.style.scale = `${s.sx.toFixed(4)} ${s.sy.toFixed(4)}`
    else if (el.style.scale) el.style.scale = ''
  }
}

// ---- scroll dimming: bright hero, calmer below ----
function dimFor(y) {
  const t = Math.min(Math.max(y / (window.innerHeight * 0.8), 0), 1)
  return 1 - 0.5 * t
}

// ---- playground controls ----
const panel = document.querySelector('.panel')
const inputs = [...panel.querySelectorAll('input[type=range]')]
const fmt = (k, v) => (k === 'exp' || k === 'chroma' || k === 'tint' || k === 'sat' || k === 'rim' ? Number(v).toFixed(2) : Math.round(v * 10) / 10)

function syncPanel() {
  const p = glass.params()
  for (const inp of inputs) {
    const k = inp.dataset.k
    inp.value = p[k]
    inp.parentElement.querySelector('output').textContent = fmt(k, p[k])
  }
}
inputs.forEach((inp) => {
  inp.addEventListener('input', () => {
    const k = inp.dataset.k
    glass.overrides[k] = parseFloat(inp.value)
    inp.parentElement.querySelector('output').textContent = fmt(k, inp.value)
  })
})

function segment(id, onPick) {
  const seg = document.getElementById(id)
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b))
    onPick(b.dataset.v)
  })
}
segment('presetSeg', (v) => { glass.setPreset(v); syncPanel() })
segment('sceneSeg', (v) => glass.setScene(v))
document.getElementById('reset').addEventListener('click', () => { glass.overrides = {}; syncPanel() })
syncPanel()

// ---- components ----
function lensFollow({ container, lens, items, setX, setW }) {
  const place = (btn) => {
    const c = container.getBoundingClientRect()
    const b = btn.getBoundingClientRect()
    setX(b.left - c.left)
    if (setW) setW(b.width)
  }
  items.forEach((btn) => btn.addEventListener('click', () => {
    items.forEach((x) => x.classList.toggle('on', x === btn))
    place(btn)
  }))
  place(items.find((b) => b.classList.contains('on')) || items[0])
  window.addEventListener('resize', () => place(items.find((b) => b.classList.contains('on'))))
}

const tabbar = document.getElementById('tabbar')
lensFollow({
  container: tabbar,
  lens: document.getElementById('lensTab'),
  items: [...tabbar.querySelectorAll('.tab')],
  setX: (x) => document.getElementById('lensTab').style.setProperty('--lx', `${x}px`),
})
const segmented = document.getElementById('segmented')
lensFollow({
  container: segmented,
  lens: document.getElementById('segLens'),
  items: [...segmented.querySelectorAll('button')],
  setX: (x) => document.getElementById('segLens').style.setProperty('--lx', `${x}px`),
  setW: (w) => document.getElementById('segLens').style.setProperty('--lw', `${w}px`),
})

const menu = document.getElementById('menu')
document.getElementById('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.add('open') })
document.addEventListener('click', (e) => { if (!menu.contains(e.target) || e.target.closest('li')) menu.classList.remove('open') })

// ---- frame loop ----
let t0 = performance.now()
function frame(now) {
  const time = reduced ? 3 : (now - t0) / 1000
  spring()
  if (glass.ok) {
    glass.dim = dimFor(window.scrollY)
    glass.render(time, window.scrollY)
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
window.addEventListener('resize', () => glass.ok && glass.resize())

