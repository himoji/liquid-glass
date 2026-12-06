import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LiquidGlass } from '../lib/index.js'
import './styles.css'

const REPO = 'https://github.com/himoji/liquid-glass'
const INSTALL = 'npx degit himoji/liquid-glass/src/lib liquid-glass'
const USAGE = `import { LiquidGlass } from './liquid-glass'

<img src="hero.jpg" data-glass-backdrop />
<LiquidGlass preset="button">Save</LiquidGlass>`

function Phone() {
  const video = useRef(null)
  useEffect(() => {
    const v = video.current
    if (!v) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return v.pause()
    // play only while on screen, so a hidden tab or a scrolled-away phone costs nothing
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? v.play().catch(() => {}) : v.pause()))
    io.observe(v)
    return () => io.disconnect()
  }, [])
  return (
    <figure className="phone">
      <div className="screen">
        <video
          ref={video}
          src="/demo/native-ui.mp4"
          poster="/demo/poster.jpg"
          muted
          loop
          autoPlay
          playsInline
          preload="auto"
          disablePictureInPicture
          data-glass-backdrop=""
        />
      </div>
    </figure>
  )
}

/** A glass lens that drifts over the photo and wobbles: it squashes along its path and breathes. Behind the page content. */
function Drifter({ size, speed = 1, phase = 0 }) {
  const box = useRef(null)
  useEffect(() => {
    const el = box.current
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0, last = 0, px = 0, py = 0, vx = 0, vy = 0
    const frame = (now) => {
      const t = (now / 1000) * speed + phase
      const s = el.offsetWidth
      const W = innerWidth, H = innerHeight
      const x = (W - s) / 2 + (W - s) / 2 * (0.66 * Math.sin(t * 0.21) + 0.34 * Math.sin(t * 0.47 + 1.3))
      const y = (H - s) / 2 + (H - s) / 2 * (0.7 * Math.sin(t * 0.29 + 0.6) + 0.3 * Math.sin(t * 0.67))
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
      if (dt) { vx += ((x - px) / dt - vx) * 0.12; vy += ((y - py) / dt - vy) * 0.12 }
      last = now; px = x; py = y
      // stretch along the dominant axis of travel, squash across it, and let the whole body breathe
      const k = Math.min((Math.abs(vx) - Math.abs(vy)) / 700, 0.3) * 0.5
      const w1 = 0.07 * Math.sin(t * 2.1), w2 = 0.07 * Math.sin(t * 1.7 + 2.2)
      const sx = (1 + k) * (1 + w1), sy = (1 - k) * (1 + w2)
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      if (!still) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [speed, phase])
  return (
    <div ref={box} className="drift" style={{ width: size, height: size }} aria-hidden="true">
      <LiquidGlass preset="lens" interactive={false} draggable={false} style={{ width: '100%', height: '100%' }} />
    </div>
  )
}

function Dialog({ dialog }) {
  const [copied, setCopied] = useState('')
  const copy = async (key, text) => {
    try { await navigator.clipboard.writeText(text) } catch { return }
    setCopied(key)
    setTimeout(() => setCopied(''), 1400)
  }
  return (
    <dialog ref={dialog} className="sheet" onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <form method="dialog" className="sheet-body">
        <header>
          <h2>Get the components</h2>
          <button className="x" aria-label="Close" value="close">×</button>
        </header>
        <p>
          Copy the folder into your React 18+ project. Wrap any element in <code>LiquidGlass</code>, and mark whatever it
          should refract with <code>data-glass-backdrop</code>.
        </p>
        <div className="code">
          <code>{INSTALL}</code>
          <button type="button" onClick={() => copy('i', INSTALL)}>{copied === 'i' ? 'Copied' : 'Copy'}</button>
        </div>
        <div className="code block">
          <pre>{USAGE}</pre>
          <button type="button" onClick={() => copy('u', USAGE)}>{copied === 'u' ? 'Copied' : 'Copy'}</button>
        </div>
        <a className="repo" href={REPO} target="_blank" rel="noreferrer">View on GitHub →</a>
      </form>
    </dialog>
  )
}

function App() {
  const dialog = useRef(null)
  return (
    <>
      <img className="bg" src="/photo/bg.webp" alt="" data-glass-backdrop="" />
      <div className="veil" aria-hidden="true" />
      <Drifter size={190} speed={1} phase={0} />
      <Drifter size={112} speed={0.8} phase={40} />
      <a className="gh" href={REPO} target="_blank" rel="noreferrer">GitHub</a>
      <main>
        <Phone />
        <section className="copy">
          <h1>Liquid Glass</h1>
          <p>Apple’s glass as React components.</p>
          <LiquidGlass as="button" preset="pill" className="cta" onClick={() => dialog.current?.showModal()}>
            Get the components
          </LiquidGlass>
        </section>
      </main>
      <Dialog dialog={dialog} />
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
