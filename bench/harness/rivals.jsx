// Other web liquid glass implementations, rendered over the same photo at the same geometry as the native capture
// (bench/geometry.json: scene, capsule and the grid of positions). ?lib=glisse|oc0|aave&variant=regular|clear&i=N
//   glisse: the npm package (MIT), as documented: an <img data-glisse-backdrop> behind a <Glass>.
//   oc0:    lg.oc0.dev's own liquid-glass.tsx + lib, from the shadcn registry its site serves (built locally, not shipped).
//   aave:   no published code; rebuilt from the displacement-map generator in aave.com's article bundle (SVG
//           feDisplacementMap on the element's own content). The map->px scale is not in the article: estimated.
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { Glass } from 'glisse'
import { LiquidGlass as Oc0Glass } from '@/components/liquid-glass'
import '../vendor/oc0/oc0.css'

import geo from '../geometry.json'
const W = geo.GW, H = geo.GH, R = geo.GR
const positions = geo.positions.map(([x, y]) => ({ x: x - W / 2, y: y - H / 2 }))
const q = new URLSearchParams(location.search)
const lib = q.get('lib') || 'glisse'
const variant = q.get('variant') || 'regular'
const bg = q.get('bg') || '/data/stage.png'

// ---- aave reconstruction: their map generator (sdf lens, erf edge falloff), feDisplacementMap on own content ----
function aaveMap(w, h, r, depth, N = 2) {
  const c = document.createElement('canvas')
  c.width = w * N; c.height = h * N
  const g = c.getContext('2d'), img = g.createImageData(c.width, c.height), d = img.data
  const erf = (x) => Math.tanh(1.7724538509 * x)
  const hw = w / 2, hh = h / 2, S = Math.min(r, hw, hh)
  for (let py = 0; py < c.height; py++) for (let px = 0; px < c.width; px++) {
    const x = ((px + 0.5) / c.width) * w - hw, y = ((py + 0.5) / c.height) * h - hh, i = (py * c.width + px) * 4
    const mx = Math.abs(x) - hw + S, my = Math.abs(y) - hh + S
    const sdf = Math.hypot(Math.max(mx, 0), Math.max(my, 0)) + Math.min(Math.max(mx, my), 0) - S
    let u = 0, v = 0, f = 0
    if (sdf < 0) {
      u = Math.max(-1, Math.min(1, x / hw)); v = Math.max(-1, Math.min(1, y / hh))
      const ww = Math.min(r, hw - depth, hh - depth)
      const ax = Math.abs(x) - (hw - depth) + ww, ay = Math.abs(y) - (hh - depth) + ww
      const dd = Math.hypot(Math.max(ax, 0), Math.max(ay, 0)) + Math.min(Math.max(ax, ay), 0) - ww
      f = 0.5 * (1 + erf(dd / (depth * Math.SQRT2)))
    }
    d[i] = Math.round((0.5 - 0.5 * u * f) * 255); d[i + 1] = Math.round((0.5 - 0.5 * v * f) * 255); d[i + 2] = 128; d[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL()
}

function Aave({ pos }) {
  const [map] = useState(() => aaveMap(W, H, R, 8))
  const scale = 0.1 * W // demo scaleX 0.1 of the lens width (estimate)
  const chroma = 0.3
  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <filter id="aave" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage href={map} x="0" y="0" width={W} height={H} result="map" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={scale * (1 + 0.2 * chroma)} xChannelSelector="R" yChannelSelector="G" result="dr" />
          <feColorMatrix in="dr" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={scale * (1 + 0.1 * chroma)} xChannelSelector="R" yChannelSelector="G" result="dg" />
          <feColorMatrix in="dg" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={scale} xChannelSelector="R" yChannelSelector="G" result="db" />
          <feColorMatrix in="db" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
          <feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg" />
          <feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1" />
        </filter>
      </svg>
      <div style={{ position: 'absolute', left: pos.x, top: pos.y, width: W, height: H, borderRadius: R, overflow: 'hidden', filter: 'url(#aave) brightness(1.1)' }}>
        <img src={bg} alt="" style={{ position: 'absolute', left: -pos.x, top: -pos.y, width: geo.W, height: geo.H }} />
      </div>
    </>
  )
}

function App() {
  const [i, setI] = useState(Number(q.get('i') || 0))
  const imgRef = useRef(null)
  useEffect(() => { window.rivals = { frame: (n) => new Promise((ok) => { setI(n); setTimeout(ok, 400) }) } }, [])
  const pos = positions[i]
  const box = { position: 'absolute', left: pos.x, top: pos.y, width: W, height: H, borderRadius: R }
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden' }}>
      <img ref={imgRef} src={bg} alt="" data-glisse-backdrop="" style={{ position: 'absolute', left: 0, top: 0, width: geo.W, height: geo.H }} />
      {lib === 'glisse' && <Glass variant={variant} style={box} />}
      {lib === 'oc0' && <Oc0Glass preset={variant === 'clear' ? 'clear' : 'regular'} radius={R} source={imgRef} style={box} />}
      {lib === 'aave' && <Aave pos={pos} />}
    </div>
  )
}

createRoot(document.getElementById('root')).render(<App />)
