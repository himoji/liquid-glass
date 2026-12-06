// Fit the engine's preset for one variant/scheme to the native captures by minimising mean absolute error over the glass
// region. Training frames 0, 4, 8 on the test card (+ the x/y gradient plates for the regular variant); the other frames
// are held out and scored afterwards by compare.sh.
// usage: node tools/fit.mjs <variant> <scheme> [evals]   -> writes ../out/fit-<variant>-<scheme>.json
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from './serve.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const [variant = 'regular', scheme = 'dark', evalsArg = '500', only = ''] = process.argv.slice(2)
const MAX_EVALS = Number(evalsArg)

// [min, max, initial step]
const SPACE = {
  innerAmt: [-120, 40, 12], innerH: [2, 70, 6], outerAmt: [-40, 60, 6], outerH: [1, 40, 4],
  mixLo: [-60, 0, 5], mixHi: [-40, 0, 5], mixOp: [0, 1, 0.15],
  blur: [0, 40, 3], blurEdge: [0, 1.5, 0.2], chroma: [0, 0.6, 0.05],
  white: [0.2, 1.6, 0.08], black: [-0.3, 0.8, 0.06], sat: [0, 2.5, 0.15], fillA: [0, 0.9, 0.08], fillL: [0, 1, 0.15],
  hlAmt: [0, 1.5, 0.15], hlH: [0.3, 12, 1], hlLevel: [0, 1, 0.15], hlAngle: [0, 360, 30],
  radial: [0, 1, 0.2],
  k0: [-0.4, 0.8, 0.04], k1: [0, 2, 0.08], k2: [-1.5, 1.5, 0.1], s0: [0, 2.5, 0.1], s1: [-2, 2, 0.1],
  lensK: [-0.5, 1.2, 0.15], lensH: [2, 70, 6],
  shadow: [0, 0.6, 0.05], shadowR: [2, 40, 4], shadowY: [-4, 20, 3],
}
const keys = only ? only.split(',') : Object.keys(SPACE)

const srv = await serve()
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
page.on('console', (m) => m.type() === 'error' && console.error('page:', m.text()))
await page.goto(`${srv.url}/harness.html?impl=after&variant=${variant}&scheme=${scheme}`)
await page.waitForFunction(() => window.harness)
await page.evaluate(() => window.harness.init('bg.png'))
await page.evaluate((g) => { window.harness.gradWeight = g }, Number(process.env.GRAD || 0))

// training targets: [backdrop url, ref key, frame]
const targets = []
for (const i of [0, 4, 8]) targets.push(['bg.png', `/ref/cap_${variant}_${scheme}/f${String(i).padStart(2, '0')}.png`, i])
if (variant === 'regular') {
  for (const c of ['x', 'y']) for (const i of [0, 4]) targets.push([`/ref/calib_${c}.png`, `/ref/calib_${c}_${scheme}/f${String(i).padStart(2, '0')}.png`, i])
}
for (const [, ref] of targets) await page.evaluate((r) => window.harness.loadRef(r, r), ref)

const start = process.env.START ? JSON.parse(fs.readFileSync(process.env.START, 'utf8')).params : await page.evaluate(() => window.harness.getParams())
const DEFAULTS = { radial: 0, lensK: 0.2, lensH: 30, k0: 0, k1: 1, k2: 0, s0: 1, s1: 0 }
for (const k of Object.keys(SPACE)) if (typeof start[k] !== 'number' || Number.isNaN(start[k]) || (k === 'lensH' && start[k] < 2)) start[k] = DEFAULTS[k] ?? 0
let evals = 0
async function loss(params) {
  evals++
  return page.evaluate(async ({ params, targets }) => {
    const h = window.harness
    h.setParams(params)
    let s = 0
    let bg = null
    for (const [b, ref, i] of targets) {
      if (b !== bg) { await h.setBg(b); bg = b }
      s += h.score(i, ref)
    }
    return s / targets.length
  }, { params, targets })
}

const clamp = (k, v) => Math.min(SPACE[k][1], Math.max(SPACE[k][0], v))
let best = { ...start }
let bestL = await loss(best)
console.log(`start loss ${bestL.toFixed(3)}`)
const step = Object.fromEntries(keys.map((k) => [k, SPACE[k][2]]))

// (1+1)-ES: perturb every key at once (gaussian, scaled by its step), keep improvements, 1/5th success rule on sigma
if (process.env.ES) {
  let sigma = 0.5, succ = 0, tries = 0
  const gauss = () => Math.sqrt(-2 * Math.log(Math.random() + 1e-12)) * Math.cos(2 * Math.PI * Math.random())
  while (evals < MAX_EVALS) {
    const trial = { ...best }
    for (const k of keys) trial[k] = clamp(k, best[k] + gauss() * sigma * SPACE[k][2])
    const l = await loss(trial)
    tries++
    if (l < bestL) { best = trial; bestL = l; succ++ }
    if (tries === 20) { sigma *= succ / tries > 0.2 ? 1.5 : 0.7; sigma = Math.min(Math.max(sigma, 0.02), 2); succ = 0; tries = 0 }
    if (evals % 50 === 0) process.stdout.write(`\revals ${evals} loss ${bestL.toFixed(3)} sigma ${sigma.toFixed(3)}   `)
  }
}
// coordinate pattern search with step halving, plus a momentum retry along the last improving direction
while (evals < MAX_EVALS) {
  let improved = false
  for (const k of keys) {
    for (const dir of [1, -1]) {
      const trial = { ...best, [k]: clamp(k, best[k] + dir * step[k]) }
      if (trial[k] === best[k]) continue
      const l = await loss(trial)
      if (l < bestL - 1e-4) {
        // keep going in this direction while it helps
        let cur = trial, curL = l
        for (let j = 0; j < 4; j++) {
          const t2 = { ...cur, [k]: clamp(k, cur[k] + dir * step[k]) }
          if (t2[k] === cur[k]) break
          const l2 = await loss(t2)
          if (l2 < curL - 1e-4) { cur = t2; curL = l2 } else break
        }
        best = cur; bestL = curL; improved = true
        break
      }
    }
    if (evals >= MAX_EVALS) break
  }
  if (!improved) {
    let tiny = true
    for (const k of keys) { step[k] /= 2; if (step[k] > SPACE[k][2] / 16) tiny = false }
    if (tiny) break
  }
  process.stdout.write(`\revals ${evals} loss ${bestL.toFixed(3)}   `)
}
console.log(`\nfinal loss ${bestL.toFixed(3)} after ${evals} evals`)
const out = path.resolve(here, `../../out/fit-${variant}-${scheme}${process.env.TAG || ''}.json`)
fs.writeFileSync(out, JSON.stringify({ variant, scheme, loss: bestL, startLoss: null, params: best }, null, 2))
console.log(JSON.stringify(best))
await browser.close()
srv.close()
