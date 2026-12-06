// iOS 26 controls, built from LiquidGlass: a switch, a slider and a segmented control whose thumbs are lenses that lift
// into glass while you hold them, plus glass buttons and a stepper. Sizes and springs are tilesim's measurements of the
// real controls (docs/spec/controls.md, glass-press.md): switch 63 x 28 with a 37 x 24 thumb, slider track 6 tall, segmented
// control 32 tall with its lens inset 2.
//
// A lens thumb is two layers in one box: a flat pill and a clear glass. Lifting fades the flat one out and the glass in
// (over the first half of the lift) while the box grows. The glass refracts whatever is marked data-glass-backdrop behind
// it, which is why each track below carries that attribute.
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { LiquidGlass } from '../lib/index.js'
import { GROW, HANG, Lane, SPRINGS, liftOpacities, useLoop } from './spring.js'

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

const Lens = forwardRef(function Lens(_, ref) {
  const box = useRef(null), flat = useRef(null), glass = useRef(null)
  useImperativeHandle(ref, () => ({
    /** cx, cy: centre in the control's box; w, h: size in px; z: lift. */
    set({ cx, cy, w, h, z }) {
      const o = liftOpacities(z)
      const b = box.current.style
      b.width = `${w}px`; b.height = `${h}px`; b.left = `${cx - w / 2}px`; b.top = `${cy - h / 2}px`
      flat.current.style.opacity = o.flat
      glass.current.style.opacity = o.glass
    },
  }), [])
  return (
    <div ref={box} className="lens" aria-hidden="true">
      <div ref={flat} className="lens-flat" />
      <div ref={glass} className="lens-glass" style={{ opacity: 0 }}>
        <LiquidGlass preset="thumb" scheme="dark" squish="none" interactive={false} draggable={false} style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  )
})

// ---------------------------------------------------------------------------------------------------------------

const OFF = [235, 235, 245, 0.3], ON = [48, 209, 88, 1]
const well = (t) => `rgba(${OFF.map((o, i) => +(o + (ON[i] - o) * clamp(t, 0, 1)).toFixed(3)).join(',')})`

export function Switch({ checked, onChange, label }) {
  const track = useRef(null), lens = useRef(null)
  const s = useRef(null)
  if (!s.current) s.current = { x: new Lane(checked ? 24 : 2), well: new Lane(checked ? 1 : 0), z: new Lane(0), held: false, moved: false, downAt: 0, releaseAt: null, startX: 0, startThumb: 0 }
  const paint = () => {
    const st = s.current, z = st.z.v
    track.current.style.background = well(st.well.v)
    lens.current.set({ cx: st.x.v + 18.5, cy: 14, w: 37 + GROW.switch[0] * z, h: 24 + GROW.switch[1] * z, z })
  }
  const start = useLoop((dt, now) => {
    const st = s.current
    if (st.releaseAt != null && now >= st.releaseAt) { st.z.to(0, SPRINGS.pressOut); st.releaseAt = null }
    st.x.step(dt); st.well.step(dt); st.z.step(dt)
    paint()
    return !(st.x.settled && st.well.settled && st.z.settled) || st.held || st.releaseAt != null
  })
  const go = (on) => {
    const st = s.current
    st.x.to(on ? 24 : 2, SPRINGS.travel)
    st.well.to(on ? 1 : 0, SPRINGS.well)
    start()
  }
  useLayoutEffect(() => { paint(); go(checked) }, [checked])

  const down = (e) => {
    if (e.button > 0) return
    const st = s.current
    e.currentTarget.setPointerCapture(e.pointerId)
    st.held = true; st.moved = false; st.releaseAt = null; st.downAt = performance.now()
    st.startX = e.clientX; st.startThumb = st.x.v
    st.z.to(1, SPRINGS.pressIn)
    start()
  }
  const move = (e) => {
    const st = s.current
    if (!st.held) return
    const dx = e.clientX - st.startX
    if (Math.abs(dx) > 3) st.moved = true
    if (st.moved) { const x = clamp(st.startThumb + dx, 2, 24); st.x.set(x); st.well.set((x - 2) / 22) }
  }
  const up = (cancelled) => () => {
    const st = s.current
    if (!st.held) return
    st.held = false
    st.releaseAt = Math.max(performance.now(), st.downAt + HANG)
    const next = cancelled ? checked : st.moved ? st.x.v > 13 : !checked
    go(next)
    if (next !== checked) onChange(next)
  }
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} className="sw"
      onPointerDown={down} onPointerMove={move} onPointerUp={up(false)} onPointerCancel={up(true)}
      onClick={(e) => { if (e.detail === 0) onChange(!checked) }}
    >
      <span ref={track} className="sw-track" data-glass-backdrop="" />
      <Lens ref={lens} />
    </button>
  )
}

// ---------------------------------------------------------------------------------------------------------------

export function Slider({ value, onChange, label }) {
  const root = useRef(null), fill = useRef(null), lens = useRef(null)
  const s = useRef({ z: new Lane(0), held: false, downAt: 0, releaseAt: null, grab: 0 })
  const val = useRef(value)
  val.current = value
  const paint = () => {
    const W = root.current.offsetWidth, z = s.current.z.v
    const cx = 18.5 + val.current * (W - 37)
    fill.current.style.width = `${cx}px`
    lens.current.set({ cx, cy: 17, w: 37 + GROW.slider[0] * z, h: 24 + GROW.slider[1] * z, z })
  }
  const start = useLoop((dt, now) => {
    const st = s.current
    if (st.releaseAt != null && now >= st.releaseAt) { st.z.to(0, SPRINGS.pressOut); st.releaseAt = null }
    st.z.step(dt)
    paint()
    return !st.z.settled || st.held || st.releaseAt != null
  })
  useLayoutEffect(() => { paint(); start() }, [value])
  useLayoutEffect(() => {
    const ro = new ResizeObserver(paint)
    ro.observe(root.current)
    return () => ro.disconnect()
  }, [])

  const toValue = (e, grab) => {
    const r = root.current.getBoundingClientRect()
    return clamp((e.clientX - r.left - grab - 18.5) / (r.width - 37), 0, 1)
  }
  const down = (e) => {
    if (e.button > 0) return
    const st = s.current, r = root.current.getBoundingClientRect()
    const px = e.clientX - r.left, cx = 18.5 + value * (r.width - 37)
    st.grab = Math.abs(px - cx) <= 26 ? px - cx : 0 // on the thumb: keep the offset; elsewhere: jump to the finger
    e.currentTarget.setPointerCapture(e.pointerId)
    st.held = true; st.releaseAt = null; st.downAt = performance.now()
    st.z.to(1, SPRINGS.pressIn)
    onChange(toValue(e, st.grab))
    start()
  }
  const move = (e) => { if (s.current.held) onChange(toValue(e, s.current.grab)) }
  const up = () => {
    const st = s.current
    if (!st.held) return
    st.held = false
    st.releaseAt = Math.max(performance.now(), st.downAt + HANG)
    start()
  }
  const key = (e) => {
    const step = e.shiftKey ? 0.2 : 0.05
    const v = { ArrowLeft: value - step, ArrowDown: value - step, ArrowRight: value + step, ArrowUp: value + step, Home: 0, End: 1 }[e.key]
    if (v == null) return
    e.preventDefault()
    onChange(clamp(v, 0, 1))
  }
  return (
    <div
      ref={root} className="sl" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
    >
      <div className="sl-max" data-glass-backdrop="" />
      <div ref={fill} className="sl-min" data-glass-backdrop="" />
      <Lens ref={lens} />
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------

export function Segmented({ options, value, onChange, label }) {
  const root = useRef(null), lens = useRef(null), labels = useRef([])
  const n = options.length
  const sel = options.indexOf(value)
  const s = useRef({ c: new Lane(0), z: new Lane(0), held: false, downAt: 0, until: 0, releaseAt: null, placed: false })
  const segW = () => root.current.offsetWidth / n
  const centre = (i) => (i + 0.5) * segW()
  const paint = () => {
    const st = s.current, z = st.z.v, sw = segW()
    const stretch = 1 + Math.min(Math.abs(st.c.vel) / 4000, 0.15) * clamp(z, 0, 1) // along the way it travels
    lens.current.set({ cx: st.c.v, cy: 16, w: (sw - 4 + GROW.segmented[0] * z) * stretch, h: 28 + GROW.segmented[1] * z, z })
  }
  const start = useLoop((dt, now) => {
    const st = s.current
    if (st.releaseAt != null && now >= st.releaseAt) { st.z.to(0, SPRINGS.lift); st.releaseAt = null }
    st.c.step(dt); st.z.step(dt)
    paint()
    return !(st.c.settled && st.z.settled) || st.held || st.releaseAt != null
  })
  useLayoutEffect(() => {
    const st = s.current
    if (!st.placed) { st.c.set(centre(sel)); st.placed = true } else if (!st.held) st.c.to(centre(sel), SPRINGS.glide)
    paint(); start()
  }, [sel])
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => { s.current.c.set(centre(sel)); paint() })
    ro.observe(root.current)
    return () => ro.disconnect()
  }, [sel])

  const segAt = (e) => clamp(Math.floor((e.clientX - root.current.getBoundingClientRect().left) / segW()), 0, n - 1)
  const touch = (i) => labels.current.forEach((l, j) => { if (l) { if (j === i && j !== sel) l.dataset.touch = '1'; else delete l.dataset.touch } })
  const down = (e) => {
    if (e.button > 0) return
    const st = s.current, i = segAt(e), now = performance.now()
    e.currentTarget.setPointerCapture(e.pointerId)
    st.held = true; st.releaseAt = null; st.downAt = now; st.until = now + HANG
    st.z.to(1, SPRINGS.lift)
    st.c.to(centre(i), SPRINGS.glide)
    touch(i)
    start()
  }
  const move = (e) => {
    const st = s.current
    if (!st.held) return
    const sw = segW(), x = e.clientX - root.current.getBoundingClientRect().left
    st.c.to(clamp(x, sw / 2, sw * n - sw / 2), SPRINGS.carry)
    touch(segAt(e))
  }
  const up = (cancelled) => (e) => {
    const st = s.current
    if (!st.held) return
    st.held = false
    const i = cancelled ? sel : segAt(e)
    touch(-1)
    st.c.to(centre(i), SPRINGS.glide)
    st.releaseAt = Math.max(performance.now(), st.until)
    if (i !== sel) onChange(options[i])
    start()
  }
  const key = (e) => {
    const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
    if (!d) return
    e.preventDefault()
    onChange(options[clamp(sel + d, 0, n - 1)])
  }
  return (
    <div
      ref={root} className="sg" role="radiogroup" tabIndex={0} aria-label={label}
      onPointerDown={down} onPointerMove={move} onPointerUp={up(false)} onPointerCancel={up(true)} onKeyDown={key}
    >
      <div className="sg-track" data-glass-backdrop="" />
      <Lens ref={lens} />
      <div className="sg-labels">
        {options.map((o, i) => (
          <span key={o} ref={(el) => (labels.current[i] = el)} className="sg-label" role="radio" aria-checked={i === sel}>{o}</span>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------

function Stepper({ value, min, max, onChange, label }) {
  // The glass root captures the pointer, so a mouse click lands on it rather than on a half: read the half from x.
  const click = (e) => {
    const b = e.target.closest?.('button[data-dir]')
    const r = e.currentTarget.getBoundingClientRect()
    const dir = b ? Number(b.dataset.dir) : e.clientX - r.left < r.width / 2 ? -1 : 1
    onChange(clamp(value + dir, min, max))
  }
  return (
    <LiquidGlass preset="pill" className="stepper" role="group" aria-label={label} style={{ width: 94, height: 32 }} onClick={click}>
      <button type="button" data-dir="-1" aria-label="Decrease" disabled={value <= min}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" /></svg>
      </button>
      <i aria-hidden="true" />
      <button type="button" data-dir="1" aria-label="Increase" disabled={value >= max}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12M12 6v12" /></svg>
      </button>
    </LiquidGlass>
  )
}

const Sun = ({ size }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
  </svg>
)

const START = { airplane: false, wifi: true, brightness: 0.62, range: 'Week', guests: 2 }
const RANGES = ['Day', 'Week', 'Month']
const PROMINENT = { fill: [0.04, 0.52, 1, 0.62] } // a blue-tinted glass, like .buttonStyle(.glassProminent)

export function Controls() {
  const [v, setV] = useState(START)
  const [applied, setApplied] = useState(false)
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }))
  const apply = () => {
    setApplied(true)
    setTimeout(() => setApplied(false), 1400)
  }
  return (
    <section className="board" aria-label="Glass controls">
      <header className="board-head">
        <h2>Controls</h2>
        <p>Press and hold a thumb: it lifts into glass.</p>
      </header>

      <div className="group" data-glass-backdrop="">
        <div className="item"><span>Airplane Mode</span><Switch checked={v.airplane} onChange={set('airplane')} label="Airplane Mode" /></div>
        <div className="item"><span>Wi-Fi</span><Switch checked={v.wifi} onChange={set('wifi')} label="Wi-Fi" /></div>
      </div>

      <div className="group stack" data-glass-backdrop="">
        <div className="item-head"><span>Brightness</span><output>{Math.round(v.brightness * 100)}%</output></div>
        <div className="slider-row">
          <Sun size={16} />
          <Slider value={v.brightness} onChange={set('brightness')} label="Brightness" />
          <Sun size={22} />
        </div>
      </div>

      <div className="group stack" data-glass-backdrop="">
        <Segmented options={RANGES} value={v.range} onChange={set('range')} label="Range" />
      </div>

      <div className="group" data-glass-backdrop="">
        <div className="item">
          <span>Guests</span>
          <span className="stepper-wrap"><output>{v.guests}</output><Stepper value={v.guests} min={1} max={9} onChange={set('guests')} label="Guests" /></span>
        </div>
      </div>

      <div className="actions-row">
        <LiquidGlass as="button" type="button" preset="pill" className="gbtn" onClick={() => setV(START)}>Reset</LiquidGlass>
        <LiquidGlass as="button" type="button" preset="pill" className="gbtn" params={PROMINENT} onClick={apply} aria-live="polite">
          {applied ? 'Applied' : 'Apply'}
        </LiquidGlass>
      </div>
    </section>
  )
}
