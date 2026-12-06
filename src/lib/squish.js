// How glass gives under a finger. Each model turns pointer state into a pose (translate, scale x/y, press 0..1) through
// springs, and is a port of what the source ships (numbers are theirs, not tuned here):
//
//   apple   tilesim's glass-press.ts, its reading of UIKit's interactive glass: a size-dependent lift on press, a rubber-
//           banded pull toward the finger that grows one axis and shrinks the other, a stiff tracking spring while held
//           and an underdamped release spring. Dragged glass stretches along its velocity (tilesim's lens rule).
//   glisse  glisse 1.0.2: press/release springs [stiffness, damping] = [417.6, 29.2] / [230, 23.7], grows 6 px (15 on
//           touch); pull stretch 1 + (6/h)·rubber, rubber = 1 − 1/(1 + len/h/(5·aspect)), shifted 8·rubber px.
//   oc0     lg.oc0.dev: one spring, ω = 12/duration with ζ = 0.76, held scale 1.04.
//   aave    aave.com's article demo: the drag position follows on a soft spring (stiffness 50, damping 13) and the shape
//           deforms along the velocity on a wobbly one (deformStiffness 66, deformDamping 4.5).
//   none    no motion.
// `amount` scales every deformation (0 = rigid, 1 = as shipped, 2 = twice as soft).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const clamp01 = (v) => clamp(v, 0, 1)

/** A critically-integrated damped spring, mass 1. */
class Spring {
  constructor(v = 0) { this.v = v; this.vel = 0 }
  step(target, k, c, dt) {
    // semi-implicit Euler in 4 ms substeps: stable for the stiffest spring here (k ~ 600)
    for (let t = dt; t > 0; t -= 0.004) {
      const h = Math.min(0.004, t)
      this.vel += (-k * (this.v - target) - c * this.vel) * h
      this.v += this.vel * h
    }
    return this.v
  }
  get settled() { return Math.abs(this.vel) < 1e-4 }
}

// tilesim flexSpec(w, h)
function flexSpec(w, h) {
  const mn = Math.min(w, h), mx = Math.max(w, h)
  const small = mx < 120
  const t = clamp01((mn - 44) / 116), u = clamp01((mx - 44) / 116)
  const d = 0.262 + (small ? 0 : 0.052 * u), d2 = 0.4 - (small ? 0 : 0.04 * u), zeta2 = 0.375 + (small ? 0 : 0.225 * u)
  return {
    lift: small ? 16 : 16 - 12 * t,
    threshold: small ? 2000 : 6000 + 18000 * t,
    track: [(2 * Math.PI / d) ** 2, 2.5 * Math.PI / d],
    release: [(2 * Math.PI / d2) ** 2, 4 * Math.PI * zeta2 / d2],
  }
}
const rubberBand = (o) => (o <= 220 ? o : 220 + (o - 220) * 0.25)

export const SQUISH_MODELS = ['apple', 'glisse', 'oc0', 'aave', 'none']

export class Pose {
  constructor() {
    this.sx = new Spring(1); this.sy = new Spring(1); this.tx = new Spring(0); this.ty = new Spring(0)
    this.press = new Spring(0)
    this.px = new Spring(0); this.py = new Spring(0) // drag position (aave follows on a spring)
    this.pressed = false
    this.pull = { x: 0, y: 0 } // pointer offset from where it went down
    this.drag = { x: 0, y: 0 } // where the drag wants the glass
    this.vel = { x: 0, y: 0 }
    this.touch = false
  }

  /** Hand the drag offset to the caller: the glass stays exactly where it is on screen, the offset reads 0 again. */
  rebase() {
    this.px.v -= this.drag.x; this.py.v -= this.drag.y
    this.drag = { x: 0, y: 0 }
  }

  /** Advance by dt seconds. w, h: the glass's untransformed size. Returns { x, y, sx, sy, press, moving }. */
  step(model, amount, w, h, dt, dragging) {
    const A = amount
    let sx = 1, sy = 1, tx = 0, ty = 0, press = this.pressed ? 1 : 0, k, c, pk = 300, pc = 30
    const v = Math.hypot(this.vel.x, this.vel.y)
    const velStretch = (s) => {
      // along the velocity 1+s, across 1−s/2, projected onto the axes (glass stays axis-aligned)
      const nx = v ? this.vel.x / v : 0, ny = v ? this.vel.y / v : 0
      sx *= 1 + s * nx * nx - (s / 2) * ny * ny
      sy *= 1 + s * ny * ny - (s / 2) * nx * nx
    }
    let posK = 0, posC = 0 // 0: the drag position is applied directly

    if (model === 'apple') {
      const f = flexSpec(w, h)
      ;[k, c] = this.pressed ? f.track : f.release
      ;[pk, pc] = [k, c]
      if (this.pressed) {
        const size = Math.max(w, h)
        const liftK = Math.min(f.lift / size, 0.25)
        if (dragging) {
          velStretch(Math.min(v / 1500, 0.2) * A)
          sx *= 1 + liftK * A; sy *= 1 + liftK * A
        } else {
          const ox = this.pull.x, oy = this.pull.y
          const ax = (rubberBand(Math.abs(ox)) / f.threshold) * A, ay = (rubberBand(Math.abs(oy)) / f.threshold) * A
          const outside = Math.abs(ox) > w / 2 || Math.abs(oy) > h / 2
          const lk = liftK * (outside ? 0.78 : 1) * A
          sx = 1 + lk + ax - ay; sy = 1 + lk - ax + ay
          tx = Math.sign(ox) * ax * w; ty = Math.sign(oy) * ay * h
        }
      }
    } else if (model === 'glisse') {
      ;[k, c] = this.pressed ? [417.6, 29.2] : [230, 23.7]
      ;[pk, pc] = [k, c]
      if (this.pressed) {
        const grow = (this.touch ? 15 : 6) * A
        sx = (w + 2 * grow) / w; sy = (h + 2 * grow) / h
        const len = Math.hypot(this.pull.x, this.pull.y)
        if (len > 0.5) {
          const nx = this.pull.x / len, ny = this.pull.y / len, aspect = Math.max(w, h) / Math.min(w, h)
          const rubber = 1 - 1 / (1 + len / h / (5 * aspect))
          const st = 1 + (6 / h) * rubber * Math.abs(Math.abs(nx) - Math.abs(ny)) * A
          if (Math.abs(nx) > Math.abs(ny)) { sx *= st; sy /= st } else { sy *= st; sx /= st }
          tx = nx * 8 * rubber * A; ty = ny * 8 * rubber * A
        }
      }
    } else if (model === 'oc0') {
      const om = 12 / 0.45, z = 0.76
      ;[k, c] = [om * om, 2 * z * om]
      ;[pk, pc] = [k, c]
      if (this.pressed) { sx = sy = 1 + 0.04 * A }
    } else if (model === 'aave') {
      ;[k, c] = [66, 4.5]
      ;[posK, posC] = [50, 13]
      velStretch(Math.min(v / 2000, 0.25) * A)
      if (this.pressed) { sx *= 1 + 0.03 * A; sy *= 1 + 0.03 * A }
    } else {
      ;[k, c] = [400, 40]
      press = 0
    }

    const out = {
      sx: this.sx.step(sx, k, c, dt), sy: this.sy.step(sy, k, c, dt),
      x: this.tx.step(tx, k, c, dt), y: this.ty.step(ty, k, c, dt),
      press: clamp01(this.press.step(press, pk, pc, dt)),
    }
    if (posK) {
      out.x += this.px.step(this.drag.x, posK, posC, dt)
      out.y += this.py.step(this.drag.y, posK, posC, dt)
    } else {
      this.px.v = this.drag.x; this.py.v = this.drag.y; this.px.vel = this.py.vel = 0
      out.x += this.drag.x; out.y += this.drag.y
    }
    // the pointer stops reporting when it stops moving: let the velocity decay
    this.vel.x *= Math.exp(-dt * 12); this.vel.y *= Math.exp(-dt * 12)
    out.sx = Math.max(0.5, out.sx); out.sy = Math.max(0.5, out.sy)
    out.moving = !(this.sx.settled && this.sy.settled && this.tx.settled && this.ty.settled && this.press.settled && this.px.settled && this.py.settled) || this.pressed || v > 1
    return out
  }
}
