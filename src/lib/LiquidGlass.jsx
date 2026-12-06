// Liquid glass for React: wrap anything and it becomes a glass surface that sticks to the page like the real one.
//
//   <img src="hero.jpg" data-glass-backdrop />            // anything the glass should see (see backdrop.js)
//   <LiquidGlass preset="button" onClick={save}>Save</LiquidGlass>
//   <LiquidGlass preset="card" variant="clear">…</LiquidGlass>
//   <LiquidGlassGroup spacing={24}>                        // members melt together when closer than `spacing`
//     <LiquidGlass preset="circle">A</LiquidGlass><LiquidGlass preset="circle">B</LiquidGlass>
//   </LiquidGlassGroup>
//
// No provider is needed (<LiquidGlassProvider> only sets scheme, a fixed page backdrop and parameter overrides).
//
// How it sticks: one shared offscreen WebGL renderer draws every glass each frame from its live on-screen box, and
// each glass copies its own pixels into a canvas that is its first child, at z-index −1 inside its own stacking
// context. So the glass is part of the element: it scrolls, lays out, animates and stacks with it, and the children
// render on top. Shapes come from the element's CSS size and border radius; transforms must stay axis-aligned
// (translate/scale; the squish models only ever produce those).
import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { GlassRenderer } from './glass-engine.js'
import { BackdropCompositor } from './backdrop.js'
import { Pose, SQUISH_MODELS } from './squish.js'

export { SQUISH_MODELS }

/** Component presets: what each kind of control gets by default. Every prop still overrides. */
export const GLASS_PRESETS = {
  button: { variant: 'regular', radius: 9999, squish: 'apple', interactive: true },
  pill: { variant: 'regular', radius: 9999, squish: 'apple', interactive: true },
  toolbar: { variant: 'regular', radius: 9999, squish: 'none' },
  circle: { variant: 'regular', radius: '50%', squish: 'apple', interactive: true },
  card: { variant: 'regular', radius: 28, squish: 'none' },
  sheet: { variant: 'regular', radius: 34, squish: 'none' },
  thumb: { variant: 'clear', radius: 9999, squish: 'glisse', interactive: true, draggable: true, params: { frost: 0.15 } },
  lens: { variant: 'clear', radius: 9999, squish: 'apple', interactive: true, draggable: true, params: { frost: 0.08, refraction: 1.3 } },
}

const PAD = 4 // canvas overhang: room for the 1 device-px hairline just outside the edge
const GROUP_PAD = 72

// ---------------------------------------------------------------------------------------------------------------
// The shared renderer: a singleton, started by the first glass on the page and stopped by the last.

class Manager {
  constructor() {
    this.glCanvas = document.createElement('canvas')
    this.renderer = new GlassRenderer(this.glCanvas, { transparent: true })
    this.ok = this.renderer.ok
    this.comp = this.ok ? new BackdropCompositor(this.renderer) : null
    this.entries = new Set()
    this.config = { scheme: 'auto', backdrop: null, overrides: {} }
    this.raf = 0
    this.last = 0
    this.sig = ''
    this.mq = matchMedia('(prefers-color-scheme: dark)')
    if (this.ok) this.renderer.setPainter(this.comp)
  }
  add(e) {
    this.entries.add(e)
    if (!this.raf && this.ok) this.raf = requestAnimationFrame((t) => this.frame(t))
  }
  remove(e) {
    this.entries.delete(e)
    if (!this.entries.size) { cancelAnimationFrame(this.raf); this.raf = 0; this.last = 0 }
  }
  configure(c) { Object.assign(this.config, c); this.sig = '' }

  frame(t) {
    this.raf = requestAnimationFrame((t) => this.frame(t))
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 1 / 60
    this.last = t
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const { config } = this
    const scheme = config.scheme === 'auto' ? (this.mq.matches ? 'dark' : 'light') : config.scheme

    // 1. motion: squish poses -> transforms (before anything reads layout)
    for (const e of this.entries) {
      if (e.kind !== 'glass') continue
      const p = e.props
      const out = e.pose.step(p.squish, p.squishAmount, e.el.offsetWidth, e.el.offsetHeight, dt, p.draggable && e.pose.pressed)
      e.out = out
      const tf = `translate(${out.x.toFixed(2)}px, ${out.y.toFixed(2)}px) scale(${out.sx.toFixed(4)}, ${out.sy.toFixed(4)})`
      if (tf !== e.tf) { e.el.style.transform = tf; e.tf = tf }
    }

    // 2. what the glass sees
    this.renderer.dprOverride = dpr
    const backdropChanged = this.comp.update(dpr, config.backdrop)
    if (backdropChanged) this.renderer.markDirty()

    // 3. shapes, grouped
    const groups = []
    let sig = `${scheme}|${innerWidth}x${innerHeight}|${dpr}`
    const shapeOf = (e) => {
      const r = e.el.getBoundingClientRect()
      const cs = getComputedStyle(e.el)
      const ow = e.el.offsetWidth || 1, oh = e.el.offsetHeight || 1
      const raw = cs.borderTopLeftRadius
      const rad = raw.endsWith('%') ? (parseFloat(raw) / 100) * Math.min(ow, oh) : parseFloat(raw) || 0
      const s = Math.max(r.width / ow, r.height / oh)
      return { x: r.left, y: r.top, w: r.width, h: r.height, r: Math.min(rad * s, r.width / 2, r.height / 2), s: Math.min(r.width / ow, r.height / oh) }
    }
    const visible = (m) => m.x + m.w > -GROUP_PAD && m.y + m.h > -GROUP_PAD && m.x < innerWidth + GROUP_PAD && m.y < innerHeight + GROUP_PAD
    const owners = []
    for (const e of this.entries) {
      if (e.kind === 'glass' && e.group) continue
      const members = e.kind === 'group' ? [...e.members].filter((m) => m.el.isConnected) : [e]
      if (!members.length) continue
      const shapes = members.map(shapeOf)
      if (!shapes.some(visible)) continue
      const p = e.props
      let op = 1
      for (let n = e.el, i = 0; n && n !== document.body && i < 8; n = n.parentElement, i++) op *= parseFloat(getComputedStyle(n).opacity)
      if (op < 0.01) continue // invisible (a lens thumb at rest): not worth a shader pass or a copy
      const press = Math.max(...members.map((m) => m.out?.press || 0))
      const sch = p.scheme || scheme
      groups.push({
        members: shapes, spacing: e.kind === 'group' ? p.spacing : 0, variant: p.variant, scheme: sch, opacity: op, press,
        scale: Math.min(...shapes.map((s) => s.s)),
        params: { glow: sch === 'light' ? 0.7 : 0.409, ...config.overrides?.[p.variant], ...p.params },
      })
      sig += `|${shapes.map((s) => `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.w.toFixed(2)},${s.h.toFixed(2)},${s.r.toFixed(1)}`).join(';')},${op},${press.toFixed(3)},${p.variant},${sch},${JSON.stringify(p.params || '')}`
      owners.push(e)
    }
    sig += JSON.stringify(config.overrides || '')
    if (!backdropChanged && sig === this.sig) return
    this.sig = sig

    // 4. render all glass at once, then hand each element its pixels
    this.renderer.scheme = scheme
    this.renderer.render(groups)
    const W = this.glCanvas.width, H = this.glCanvas.height
    for (const e of owners) {
      const pad = e.kind === 'group' ? GROUP_PAD : PAD
      const ow = e.el.offsetWidth, oh = e.el.offsetHeight
      const s = e.kind === 'glass' ? Math.max(e.out?.sx || 1, e.out?.sy || 1) : 1
      const cw = Math.max(1, Math.round((ow + 2 * pad) * dpr * s)), ch = Math.max(1, Math.round((oh + 2 * pad) * dpr * s))
      const c = e.canvas
      if (!c) continue
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch }
      const css = `${ow + 2 * pad}px`, cssh = `${oh + 2 * pad}px`
      if (c.style.width !== css) c.style.width = css
      if (c.style.height !== cssh) c.style.height = cssh
      const cr = c.getBoundingClientRect()
      e.ctx.clearRect(0, 0, cw, ch)
      // source rect in GL pixels, clipped to the GL canvas (WebKit draws nothing for an out-of-bounds source rect)
      let sx = cr.left * dpr, sy = cr.top * dpr, sw = cr.width * dpr, sh = cr.height * dpr
      const kx = cw / sw, ky = ch / sh
      let dx = 0, dy = 0
      if (sx < 0) { dx = -sx * kx; sw += sx; sx = 0 }
      if (sy < 0) { dy = -sy * ky; sh += sy; sy = 0 }
      sw = Math.min(sw, W - sx); sh = Math.min(sh, H - sy)
      if (sw > 0 && sh > 0) e.ctx.drawImage(this.glCanvas, sx, sy, sw, sh, dx, dy, sw * kx, sh * ky)
    }
  }
}

let manager = null
const getManager = () => (manager ||= new Manager())
const webglOK = () => typeof window !== 'undefined' && getManager().ok

// ---------------------------------------------------------------------------------------------------------------

/** Optional page-wide settings. `backdrop`: an image URL / <img> / <video> / <canvas> fixed behind the whole page. */
export function LiquidGlassProvider({ scheme = 'auto', backdrop, overrides, children }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    if (!backdrop || typeof backdrop !== 'string') return setSrc(backdrop || null)
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => setSrc(im)
    im.src = backdrop
  }, [backdrop])
  useLayoutEffect(() => { getManager().configure({ scheme, backdrop: src, overrides: overrides || {} }) }, [scheme, src, overrides])
  return children
}

const GroupCtx = createContext(null)

function useEntry(kind, props, group) {
  const el = useRef(null)
  const canvas = useRef(null)
  const entry = useRef(null)
  if (!entry.current) entry.current = { kind, props, pose: new Pose(), members: new Set(), group }
  entry.current.props = props
  useLayoutEffect(() => {
    const e = entry.current
    const m = getManager()
    e.el = el.current
    e.canvas = canvas.current
    e.ctx = canvas.current?.getContext('2d')
    e.group = group
    if (group) group.members.add(e)
    m.add(e)
    return () => { m.remove(e); group?.members.delete(e) }
  }, [group])
  return { el, canvas, entry }
}

function fallbackStyle(variant) {
  return variant === 'clear'
    ? { backdropFilter: 'blur(2px) saturate(1.3)', WebkitBackdropFilter: 'blur(2px) saturate(1.3)', background: 'rgba(255,255,255,0.06)' }
    : { backdropFilter: 'blur(10px) saturate(1.8)', WebkitBackdropFilter: 'blur(10px) saturate(1.8)', background: 'rgba(255,255,255,0.14)' }
}

const canvasStyle = (pad) => ({
  position: 'absolute', left: -pad, top: -pad, zIndex: -1, pointerEvents: 'none', userSelect: 'none', WebkitUserSelect: 'none',
})

/**
 * A glass surface around its children.
 *  preset        button | pill | toolbar | circle | card | sheet | thumb | lens  (defaults below, every prop overrides)
 *  variant       regular | clear
 *  scheme        dark | light (default: the provider's, else the OS setting)
 *  squish        apple | glisse | oc0 | aave | none     squishAmount: 0..2
 *  interactive   responds to press;  draggable: follows the pointer
 *  onDragStart   () => void, a draggable glass was grabbed
 *  onDragEnd     ({ dx, dy, vx, vy }) => void, it was let go: how far it was dragged (px) and the throw velocity (px/s).
 *                Giving this prop hands the position to you: the drag offset is reset to 0 afterwards, so add dx, dy to
 *                wherever you keep the glass (otherwise it stays where it was dropped).
 *  params        engine overrides for this glass: innerAmt, innerH, outerAmt, outerH, blur, chroma, white, black, sat,
 *                fill: [r, g, b, a], contour, glow, …  (see glass-engine.js PARAM_KEYS)
 */
export const LiquidGlass = forwardRef(function LiquidGlass(
  { as: Tag = 'div', preset, variant, scheme, squish, squishAmount = 1, interactive, draggable, onDragStart, onDragEnd, params, style, children, ...rest },
  ref,
) {
  const d = GLASS_PRESETS[preset] || {}
  const group = useContext(GroupCtx)
  const props = {
    variant: variant || group?.props.variant || d.variant || 'regular', scheme,
    params: d.params ? { ...d.params, ...params } : params,
    squish: squish || d.squish || 'none', squishAmount,
    interactive: interactive ?? d.interactive ?? false, draggable: draggable ?? d.draggable ?? false,
    onDragStart, onDragEnd,
  }
  const { el, canvas, entry } = useEntry('glass', props, group)
  useImperativeHandle(ref, () => el.current)
  const [ok, setOk] = useState(true)
  useEffect(() => setOk(webglOK()), [])

  useEffect(() => {
    const node = el.current
    const pose = entry.current.pose
    let start = null, lastT = 0, lastX = 0, lastY = 0
    const down = (e) => {
      const p = entry.current.props
      if (!p.interactive && !p.draggable) return
      if (e.button > 0) return
      if (p.draggable) e.preventDefault() // no text selection or native image drag (WebKit starts one on pointerdown)
      node.setPointerCapture(e.pointerId)
      pose.pressed = true
      pose.touch = e.pointerType === 'touch'
      start = { x: e.clientX, y: e.clientY, dx: pose.drag.x, dy: pose.drag.y }
      if (p.draggable) p.onDragStart?.()
      lastT = e.timeStamp; lastX = e.clientX; lastY = e.clientY
    }
    const move = (e) => {
      if (!start) return
      pose.pull = { x: e.clientX - start.x, y: e.clientY - start.y }
      if (entry.current.props.draggable) pose.drag = { x: start.dx + pose.pull.x, y: start.dy + pose.pull.y }
      const dt = Math.max(1, e.timeStamp - lastT) / 1000
      const k = 0.35
      pose.vel = { x: pose.vel.x * (1 - k) + ((e.clientX - lastX) / dt) * k, y: pose.vel.y * (1 - k) + ((e.clientY - lastY) / dt) * k }
      lastT = e.timeStamp; lastX = e.clientX; lastY = e.clientY
    }
    const up = () => {
      const p = entry.current.props
      if (start && p.draggable && p.onDragEnd) {
        p.onDragEnd({ dx: pose.drag.x, dy: pose.drag.y, vx: pose.vel.x, vy: pose.vel.y })
        pose.rebase()
      }
      start = null; pose.pressed = false; pose.pull = { x: 0, y: 0 }
    }
    node.addEventListener('pointerdown', down)
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
    return () => {
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
    }
  }, [])

  const radius = style?.borderRadius ?? d.radius ?? 9999
  return (
    <Tag
      ref={el}
      data-liquid-glass=""
      {...rest}
      style={{
        position: 'relative',
        isolation: 'isolate',
        borderRadius: radius,
        transformOrigin: '50% 50%',
        touchAction: props.draggable ? 'none' : undefined,
        cursor: props.draggable ? 'grab' : props.interactive ? 'pointer' : undefined,
        userSelect: props.draggable ? 'none' : undefined,
        WebkitUserSelect: props.draggable ? 'none' : undefined,
        WebkitTouchCallout: 'none',
        ...(ok ? null : fallbackStyle(props.variant)),
        ...style,
      }}
    >
      {ok && !group && <canvas ref={canvas} aria-hidden="true" style={canvasStyle(PAD)} />}
      {children}
    </Tag>
  )
})

/** Glass that melts together: members closer than `spacing` (px) merge with a smooth union and share one canvas. */
export function LiquidGlassGroup({ as: Tag = 'div', spacing = 24, variant = 'regular', scheme, params, style, children, ...rest }) {
  const props = { spacing, variant, scheme, params }
  const holder = useRef(null)
  if (!holder.current) holder.current = { kind: 'group', props, pose: null, members: new Set() }
  holder.current.props = props
  const el = useRef(null)
  const canvas = useRef(null)
  useLayoutEffect(() => {
    const e = holder.current
    e.el = el.current
    e.canvas = canvas.current
    e.ctx = canvas.current?.getContext('2d')
    const m = getManager()
    m.add(e)
    return () => m.remove(e)
  }, [])
  const [ok, setOk] = useState(true)
  useEffect(() => setOk(webglOK()), [])
  return (
    <GroupCtx.Provider value={holder.current}>
      <Tag ref={el} {...rest} style={{ position: 'relative', isolation: 'isolate', ...style }}>
        {ok && <canvas ref={canvas} aria-hidden="true" style={canvasStyle(GROUP_PAD)} />}
        {children}
      </Tag>
    </GroupCtx.Provider>
  )
}

/** Spread onto anything the glass should see: <img {...glassBackdrop} />, <h1 {...glassBackdrop('text')} />. */
export function glassBackdrop(mode = '') { return { 'data-glass-backdrop': mode } }
