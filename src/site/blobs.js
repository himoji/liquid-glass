// What a blob is: the settings the panel edits, and the code those settings stand for.

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export const MAX_BLOBS = 6

export const BLOB_DEFAULTS = Object.freeze({
  variant: 'clear', // regular | clear
  scheme: 'auto', // auto | dark | light
  squish: 'apple', // see SQUISH_MODELS
  squishAmount: 1, // 0 rigid .. 2 twice as soft
  size: 190, // height in px
  aspect: 1, // width / height
  refraction: 1.3, // how hard the rim bends the photo
  frost: 0.08, // blur of what is behind
  tint: null, // fill alpha; null keeps the fitted one
  drift: !reduced, // wander on its own when nobody holds it
  speed: 1, // drift speed
  wobble: reduced ? 0 : 1, // stretch along its path and breathing, 0 = rigid
})

let next = 1
export function makeBlob(over = {}) {
  const id = next++
  return { id, name: `Blob ${id}`, ...BLOB_DEFAULTS, ...over }
}

export const START_BLOBS = [makeBlob(), makeBlob({ size: 112, speed: 0.8 })]

const r = (v) => String(+Number(v).toFixed(3))

function paramsOf(b) {
  const p = { frost: b.frost, refraction: b.refraction }
  if (b.tint != null) p.tint = b.tint
  return p
}

/** The JSX that reproduces this blob's glass (position and motion live in Blob.jsx). */
export function blobCode(b) {
  const params = Object.entries(paramsOf(b)).map(([k, v]) => `${k}: ${r(v)}`).join(', ')
  const lines = ['<LiquidGlass', '  preset="lens"', `  variant="${b.variant}"`]
  if (b.scheme !== 'auto') lines.push(`  scheme="${b.scheme}"`)
  lines.push(
    `  squish="${b.squish}"`,
    `  squishAmount={${r(b.squishAmount)}}`,
    `  params={{ ${params} }}`,
    `  style={{ width: ${Math.round(b.size * b.aspect)}, height: ${b.size} }}`,
    '  draggable',
    '/>',
  )
  return `import { LiquidGlass } from './liquid-glass'\n\n${lines.join('\n')}`
}

/** What the library resolves from the `lens` preset plus these settings. */
export function effective(b) {
  return {
    preset: 'lens',
    variant: b.variant,
    scheme: b.scheme === 'auto' ? 'follows the OS' : b.scheme,
    squish: b.squish,
    squishAmount: b.squishAmount,
    interactive: true,
    draggable: true,
    radius: 9999,
    params: paramsOf(b),
    size: `${Math.round(b.size * b.aspect)} × ${b.size}`,
  }
}
