import { useEffect, useRef, useState } from 'react'
import { SQUISH_MODELS } from '../lib/index.js'
import blobSource from './Blob.jsx?raw'
import { BLOB_DEFAULTS, MAX_BLOBS, blobCode, effective } from './blobs.js'
import { useCopy } from './useCopy.js'

function Range({ label, value, shown = value, min, max, step, unit = '', onChange, disabled }) {
  return (
    <label className="row" data-disabled={disabled || undefined}>
      <span>{label}</span>
      <output>{typeof shown === 'number' ? +shown.toFixed(2) : shown}{typeof shown === 'number' ? unit : ''}</output>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function Segmented({ label, value, options, onChange }) {
  return (
    <div className="row seg-row">
      <span>{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)}>{o}</button>
        ))}
      </div>
    </div>
  )
}

/** Position and speed of the blob, read from the simulation every frame without re-rendering React. */
function Readout({ live, id }) {
  const ref = useRef(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const s = live.get(id)
      if (s && ref.current) ref.current.textContent = `x ${Math.round(s.x)}   y ${Math.round(s.y)}   ${Math.round(Math.hypot(s.vx, s.vy))} px/s${s.held ? '   held' : ''}`
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [live, id])
  return <code ref={ref} className="readout" aria-hidden="true" />
}

function SettingsTab({ blob, live, update, onReset, onRemove, canRemove }) {
  const set = (k) => (v) => update(blob.id, { [k]: v })
  return (
    <div className="tab">
      <div className="readout-row"><span>Live</span><Readout live={live} id={blob.id} /></div>

      <h3>Shape</h3>
      <Range label="Size" value={blob.size} min={60} max={320} step={1} unit=" px" onChange={set('size')} />
      <Range label="Width ×" value={blob.aspect} min={0.5} max={2.5} step={0.05} onChange={set('aspect')} />

      <h3>Glass</h3>
      <Segmented label="Variant" value={blob.variant} options={['clear', 'regular']} onChange={set('variant')} />
      <Segmented label="Scheme" value={blob.scheme} options={['auto', 'dark', 'light']} onChange={set('scheme')} />
      <Range label="Refraction" value={blob.refraction} min={0} max={3} step={0.05} onChange={set('refraction')} />
      <Range label="Frost" value={blob.frost} min={0} max={1.5} step={0.01} onChange={set('frost')} />
      <Range label="Tint" value={blob.tint ?? 0.2} shown={blob.tint == null ? 'fitted' : blob.tint} min={0} max={0.8} step={0.01} onChange={set('tint')} />

      <h3>Press and drag</h3>
      <label className="row">
        <span>Squish model</span>
        <select value={blob.squish} onChange={(e) => update(blob.id, { squish: e.target.value })}>
          {SQUISH_MODELS.map((m) => <option key={m}>{m}</option>)}
        </select>
      </label>
      <Range label="Squish amount" value={blob.squishAmount} min={0} max={2} step={0.05} onChange={set('squishAmount')} />

      <h3>Motion</h3>
      <label className="row switch">
        <span>Drift on its own</span>
        <input type="checkbox" checked={blob.drift} onChange={(e) => update(blob.id, { drift: e.target.checked })} />
      </label>
      <Range label="Drift speed" value={blob.speed} min={0} max={3} step={0.05} disabled={!blob.drift} onChange={set('speed')} />
      <Range label="Wobble" value={blob.wobble} min={0} max={2} step={0.05} onChange={set('wobble')} />

      <div className="actions">
        <button type="button" onClick={onReset}>Reset</button>
        <button type="button" onClick={onRemove} disabled={!canRemove}>Remove</button>
      </div>
    </div>
  )
}

function CodeTab({ blob }) {
  const [copied, copy] = useCopy()
  const usage = blobCode(blob)
  const resolved = JSON.stringify(effective(blob), null, 2)
  return (
    <div className="tab">
      <h3>Usage<button type="button" onClick={() => copy('u', usage)}>{copied === 'u' ? 'Copied' : 'Copy'}</button></h3>
      <pre><code>{usage}</code></pre>
      <p className="note">The glass only. Position, throwing and drifting are in <code>Blob.jsx</code> below.</p>

      <h3>What the library resolves</h3>
      <pre><code>{resolved}</code></pre>

      <h3>Blob.jsx<button type="button" onClick={() => copy('s', blobSource)}>{copied === 's' ? 'Copied' : 'Copy'}</button></h3>
      <pre className="source" tabIndex={0}><code>{blobSource}</code></pre>
    </div>
  )
}

export function Settings({ open, onClose, blobs, selected, onSelect, update, add, remove, live }) {
  const [tab, setTab] = useState('settings')
  const blob = blobs.find((b) => b.id === selected) || blobs[0]
  return (
    <aside className="panel" data-open={open} inert={!open} aria-label="Blob settings">
      <header>
        <h2>Blobs</h2>
        <button type="button" className="x" aria-label="Close settings" onClick={onClose}>×</button>
      </header>

      <div className="chips" role="tablist" aria-label="Blobs">
        {blobs.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={b.id === blob.id} onClick={() => onSelect(b.id)}>{b.name}</button>
        ))}
        <button type="button" className="add" aria-label="Add a blob" disabled={blobs.length >= MAX_BLOBS} onClick={add}>+</button>
      </div>

      <div className="tabs" role="tablist" aria-label="Panel">
        {[['settings', 'Settings'], ['code', 'Code']].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      <div className="scroll">
        {tab === 'settings' ? (
          <SettingsTab
            blob={blob}
            live={live}
            update={update}
            canRemove={blobs.length > 1}
            onReset={() => update(blob.id, BLOB_DEFAULTS)}
            onRemove={() => remove(blob.id)}
          />
        ) : (
          <CodeTab blob={blob} />
        )}
      </div>
    </aside>
  )
}
