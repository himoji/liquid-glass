import { StrictMode, useCallback, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LiquidGlass } from '../lib/index.js'
import { Blob } from './Blob.jsx'
import { Controls } from './Controls.jsx'
import { Settings } from './Settings.jsx'
import { MAX_BLOBS, START_BLOBS, makeBlob } from './blobs.js'
import { useCopy } from './useCopy.js'
import './styles.css'

const REPO = 'https://github.com/himoji/liquid-glass'
const INSTALL = 'npx degit himoji/liquid-glass/src/lib liquid-glass'
const USAGE = `import { LiquidGlass } from './liquid-glass'

<img src="hero.jpg" data-glass-backdrop />
<LiquidGlass preset="button">Save</LiquidGlass>`

function Dialog({ dialog }) {
  const [copied, copy] = useCopy()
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
  const live = useRef(new Map()).current // id -> the blob's running simulation, read by the panel's readout
  const [blobs, setBlobs] = useState(START_BLOBS)
  const [selected, setSelected] = useState(START_BLOBS[0].id)
  const [open, setOpen] = useState(false)

  const update = useCallback((id, patch) => setBlobs((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b))), [])
  const add = () => {
    if (blobs.length >= MAX_BLOBS) return
    const b = makeBlob({ size: 90 + Math.round(Math.random() * 90) })
    setBlobs([...blobs, b])
    setSelected(b.id)
  }
  const remove = (id) => {
    if (blobs.length < 2) return
    const rest = blobs.filter((b) => b.id !== id)
    setBlobs(rest)
    if (id === selected) setSelected(rest[0].id)
  }

  return (
    <div className="app" data-panel={open}>
      <img className="bg" src="/photo/bg.webp" alt="" data-glass-backdrop="" />
      <div className="veil" aria-hidden="true" />
      <nav className="top">
        <a href="/blog/">Notes</a>
        <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        <LiquidGlass as="button" type="button" preset="pill" className="set-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          Settings
        </LiquidGlass>
      </nav>
      <main>
        <Controls />
        <section className="copy">
          <h1 data-glass-backdrop="text">Liquid Glass</h1>
          <p data-glass-backdrop="text">Apple’s glass as React components.</p>
          <LiquidGlass as="button" preset="pill" className="cta" onClick={() => dialog.current?.showModal()}>
            Get the components
          </LiquidGlass>
          <small className="hint" data-glass-backdrop="text">Pick up the blobs. Settings shows their code.</small>
        </section>
      </main>
      {blobs.map((b) => (
        <Blob key={b.id} blob={b} live={live} selected={open && b.id === selected} onSelect={setSelected} />
      ))}
      <Settings open={open} onClose={() => setOpen(false)} blobs={blobs} selected={selected} onSelect={setSelected} update={update} add={add} remove={remove} live={live} />
      <Dialog dialog={dialog} />
    </div>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
