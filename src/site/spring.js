// Springs for the control demos. The numbers are tilesim's (docs/spec/glass-press.md, control-lens.ts), which read them
// from the iOS 26 controls: the switch and slider thumbs lift with one pair of springs, the segmented lens glides and
// carries with UIKit's (duration, damping ratio) springs.
import { useCallback, useEffect, useRef } from 'react'

/** UIKit's (duration s, damping ratio) spring as stiffness and damping, mass 1. */
export const uikit = (d, z) => ({ k: (2 * Math.PI / d) ** 2, c: (4 * Math.PI * z) / d })

export const SPRINGS = {
  /** Thumb press-in, with the initial velocity it starts at (1/s of lift). */
  pressIn: { k: 541.542, c: 29.0888, vel: 17.3293 },
  /** Thumb release. */
  pressOut: { k: 157.914, c: 17.5929, vel: -2.52662 },
  /** Switch thumb travel, uikit (0.3, 1). */
  travel: uikit(0.3, 1),
  /** Switch track colour ("SwitchWellPosition"). */
  well: { k: 85.38, c: 18.48 },
  /** Segmented lens: a tap's slide, the lens following a finger, lift in and out. */
  glide: uikit(0.4, 0.85),
  carry: uikit(0.2, 0.85),
  lift: uikit(0.25, 1),
}

/** A lift stays at least this long after the touch (ms), so a quick tap still shows the lens. */
export const HANG = 220

/** Growth of a lens at full lift, in px: [width, height]. */
export const GROW = { switch: [21, 115 / 3 - 24], slider: [20.35, 13.2], segmented: [24, 16] }

/** One animated value that eases toward a target with a spring. */
export class Lane {
  constructor(v = 0) { this.v = v; this.vel = 0; this.target = v; this.k = 100; this.c = 20 }
  to(target, { k, c, vel }) { this.target = target; this.k = k; this.c = c; if (vel != null) this.vel = vel }
  set(v) { this.v = v; this.vel = 0; this.target = v }
  step(dt) {
    // semi-implicit Euler in 4 ms substeps: stable for the stiffest spring here
    for (let t = dt; t > 0; t -= 0.004) {
      const h = Math.min(0.004, t)
      this.vel += (-this.k * (this.v - this.target) - this.c * this.vel) * h
      this.v += this.vel * h
    }
    return this.v
  }
  get settled() { return Math.abs(this.v - this.target) < 1e-3 && Math.abs(this.vel) < 1e-2 }
}

/** A lens at lift z: the flat thumb fades out and the glass fades in over the first half of the lift (tilesim pressLiftOpacities). */
export const liftOpacities = (z) => ({ flat: Math.max(0, 1 - z / 0.5), glass: Math.min(1, Math.max(0, z / 0.5)) })

/**
 * Runs `fn(dt, nowMs)` every frame until it returns false. `start()` wakes it again, so a control that is at rest
 * costs nothing.
 */
export function useLoop(fn) {
  const s = useRef({ raf: 0, last: 0, fn })
  s.current.fn = fn
  const start = useCallback(() => {
    const st = s.current
    if (st.raf) return
    st.last = 0
    const tick = (now) => {
      const dt = st.last ? Math.min(0.05, (now - st.last) / 1000) : 1 / 60
      st.last = now
      st.raf = requestAnimationFrame(tick)
      if (!st.fn(dt, now)) { cancelAnimationFrame(st.raf); st.raf = 0 }
    }
    st.raf = requestAnimationFrame(tick)
  }, [])
  useEffect(() => () => cancelAnimationFrame(s.current.raf), [])
  return start
}
