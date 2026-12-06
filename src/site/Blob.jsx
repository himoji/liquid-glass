// A glass blob you can pick up. Drag it, throw it, and it carries on drifting by itself.
//
// The blob's position lives here, not in the glass. A wrapper is moved every frame. While you hold the blob, the
// library's own `draggable` makes the glass follow the pointer, so the squish model still sees the drag. On release,
// `onDragEnd` hands back the drag distance and the throw velocity, we fold the distance into the wrapper position, and
// the physics below carry on from where you let go.
import { useEffect, useRef } from 'react'
import { LiquidGlass } from '../lib/index.js'

const DRIFT = 60 // px/s at speed 1
const EASE = 2 // 1/s: how fast a throw settles into the drift (or into rest, when drift is off)
const BOUNCE = 0.8 // speed kept after hitting a wall

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const frac = (n) => n - Math.floor(n)

export function Blob({ blob, live, selected, onSelect }) {
  const box = useRef(null)
  const cfg = useRef(blob)
  cfg.current = blob
  const sim = useRef(null)
  if (!sim.current) sim.current = { x: NaN, y: NaN, vx: 0, vy: 0, held: false, calm: 1, phase: blob.id * 2.399 }

  useEffect(() => {
    const el = box.current
    const s = sim.current
    live.set(blob.id, s)
    let raf = 0, last = 0
    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      const c = cfg.current
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
      last = now
      const t = now / 1000
      const w = el.offsetWidth, h = el.offsetHeight
      const maxX = Math.max(0, innerWidth - w), maxY = Math.max(0, innerHeight - h)
      if (Number.isNaN(s.x)) {
        s.x = maxX * (0.1 + 0.8 * frac(blob.id * 0.618))
        s.y = maxY * (0.1 + 0.8 * frac(blob.id * 0.382 + 0.5))
      }

      if (!s.held) {
        // The heading turns slowly; the velocity eases toward it, so a throw decays into the drift.
        const speed = c.drift ? DRIFT * c.speed : 0
        const a = s.phase + 2.4 * Math.sin(t * 0.11 + s.phase) + 1.3 * Math.sin(t * 0.27 + 2 * s.phase)
        // near a wall, lean away from it so the drift doesn't hug the edge
        const lean = (p, max) => clamp((80 - p) / 80, 0, 1) - clamp((p - (max - 80)) / 80, 0, 1)
        const k = 1 - Math.exp(-dt * EASE)
        s.vx += (Math.cos(a) * speed + lean(s.x, maxX) * speed * 1.5 - s.vx) * k
        s.vy += (Math.sin(a) * speed + lean(s.y, maxY) * speed * 1.5 - s.vy) * k
        s.x += s.vx * dt
        s.y += s.vy * dt
        // walls: bounce when moving outward, ease back in when dropped past the edge
        if (s.x < 0) { if (s.vx < 0) { s.x = 0; s.vx = -s.vx * BOUNCE } else s.x -= s.x * (1 - Math.exp(-dt * 10)) }
        else if (s.x > maxX) { if (s.vx > 0) { s.x = maxX; s.vx = -s.vx * BOUNCE } else s.x += (maxX - s.x) * (1 - Math.exp(-dt * 10)) }
        if (s.y < 0) { if (s.vy < 0) { s.y = 0; s.vy = -s.vy * BOUNCE } else s.y -= s.y * (1 - Math.exp(-dt * 10)) }
        else if (s.y > maxY) { if (s.vy > 0) { s.y = maxY; s.vy = -s.vy * BOUNCE } else s.y += (maxY - s.y) * (1 - Math.exp(-dt * 10)) }
      }

      // Stretch along the path and breathe. Eased to nothing while held, so the pointer offset stays exact.
      s.calm += ((s.held ? 0 : 1) - s.calm) * (1 - Math.exp(-dt * 14))
      const wob = c.wobble * s.calm
      const stretch = clamp((Math.abs(s.vx) - Math.abs(s.vy)) / 700, -0.3, 0.3) * 0.5 * wob
      const sx = (1 + stretch) * (1 + 0.07 * wob * Math.sin(t * 2.1 + s.phase))
      const sy = (1 - stretch) * (1 + 0.07 * wob * Math.sin(t * 1.7 + s.phase + 2.2))
      el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); live.delete(blob.id) }
  }, [blob.id, live])

  const onDragStart = () => {
    const s = sim.current
    s.held = true
    s.vx = s.vy = 0
    onSelect(blob.id)
  }
  const onDragEnd = ({ dx, dy, vx, vy }) => {
    const s = sim.current
    s.x += dx
    s.y += dy
    s.vx = vx
    s.vy = vy
    s.held = false
  }
  const onKeyDown = (e) => {
    const d = e.shiftKey ? 80 : 24
    const move = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key]
    if (!move) return
    e.preventDefault()
    const s = sim.current
    s.x += move[0]; s.y += move[1]; s.vx = s.vy = 0
    onSelect(blob.id)
  }

  const params = { frost: blob.frost, refraction: blob.refraction }
  if (blob.tint != null) params.tint = blob.tint
  return (
    <div ref={box} className="blob" data-selected={selected} style={{ width: blob.size * blob.aspect, height: blob.size }}>
      <LiquidGlass
        preset="lens"
        variant={blob.variant}
        scheme={blob.scheme === 'auto' ? undefined : blob.scheme}
        squish={blob.squish}
        squishAmount={blob.squishAmount}
        params={params}
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className="blob-glass"
        role="button"
        tabIndex={0}
        aria-label={`${blob.name}: drag to move, arrow keys nudge`}
        onKeyDown={onKeyDown}
        onFocus={() => onSelect(blob.id)}
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  )
}
