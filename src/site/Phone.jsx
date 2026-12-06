// A live phone: real React inside a bezel, drawn with the same glass components the page documents.
// The wallpaper, app tiles and labels carry data-glass-backdrop, so every glass here (and every blob that
// passes over the phone) refracts them as they change.
import { useEffect, useState } from 'react'
import { LiquidGlass } from '../lib/index.js'

const ICONS = {
  mail: 'M4 6h16v12H4z|M4 7l8 6 8-6',
  calendar: 'M4 6h16v14H4z|M4 10h16|M8 3v4|M16 3v4',
  notes: 'M6 3h12v18H6z|M9 8h6|M9 12h6|M9 16h4',
  clock: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0z|M12 7v5l3 2',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3z|M15.5 14a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0z',
  map: 'M9 4l6 2 6-2v14l-6 2-6-2-6 2V6z|M9 4v14|M15 6v14',
  music: 'M9 18V6l10-2v12|M9 18a2 2 0 11-4 0 2 2 0 014 0z|M19 16a2 2 0 11-4 0 2 2 0 014 0z',
  weather: 'M7 18a4 4 0 010-8 5 5 0 019.5 1A3.5 3.5 0 0117 18z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2z',
  settings: 'M4 7h9|M17 7h3|M4 17h3|M11 17h9|M13 7a2 2 0 104 0 2 2 0 10-4 0|M7 17a2 2 0 104 0 2 2 0 10-4 0',
  chat: 'M4 5h16v11H9l-5 4z',
  compass: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0z|M15.5 8.5l-2 5-5 2 2-5z',
  wifi: 'M2 9a15 15 0 0120 0|M5.5 12.5a10 10 0 0113 0|M9 16a5 5 0 016 0|M12 19.2v.1',
  plane: 'M2 12l20-8-7 18-3-8z',
  moon: 'M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  prev: 'M19 5v14L8 12z|M5 5v14',
  next: 'M5 5v14l11-7z|M19 5v14',
  play: 'M7 4v16l13-8z',
  pause: 'M7 4h3v16H7z|M14 4h3v16h-3z',
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name].split('|').map((d, i) => <path key={i} d={d} />)}
    </svg>
  )
}

const APPS = [
  ['Mail', '#2f6df6', 'mail'], ['Calendar', '#e0483f', 'calendar'], ['Notes', '#e8b020', 'notes'], ['Clock', '#2a2a30', 'clock'],
  ['Camera', '#6b6f78', 'camera'], ['Maps', '#2fa866', 'map'], ['Weather', '#3a8fd8', 'weather'], ['Settings', '#7b7f8a', 'settings'],
]
const DOCK = [['Phone', '#2fb85c', 'phone'], ['Messages', '#34c46a', 'chat'], ['Safari', '#1d86e0', 'compass'], ['Music', '#e83e5c', 'music']]
const TOGGLES = [['Wi-Fi', 'wifi', true], ['Airplane mode', 'plane', false], ['Focus', 'moon', false], ['Flashlight', 'bolt', false]]
const TRACKS = [
  { title: 'Glass Hours', artist: 'Dotonbori', len: 214, color: '#d94b73' },
  { title: 'Night Ferry', artist: 'Yoru', len: 187, color: '#3a78bd' },
  { title: 'Soft Refraction', artist: 'Lumen', len: 241, color: '#c8943a' },
]

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const hhmm = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
const longDate = (d) => d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(id)
  }, [])
  return now
}

export function Phone() {
  const now = useClock()
  const [track, setTrack] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [elapsed, setElapsed] = useState(61)
  const [on, setOn] = useState(() => Object.fromEntries(TOGGLES.map(([n, , v]) => [n, v])))
  const [toast, setToast] = useState(null)
  const t = TRACKS[track]

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => {
      setElapsed((e) => {
        if (e + 0.5 < t.len) return e + 0.5
        setTrack((n) => (n + 1) % TRACKS.length)
        return 0
      })
    }, 500)
    return () => clearInterval(id)
  }, [playing, t.len])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 1500)
    return () => clearTimeout(id)
  }, [toast])

  const skip = (d) => { setTrack((n) => (n + d + TRACKS.length) % TRACKS.length); setElapsed(0) }
  const open = (name) => setToast({ text: `Opened ${name}`, n: Date.now() })

  return (
    <figure className="phone" data-glass-backdrop="">
      <div className="screen">
        <img className="ph-wall" src="/photo/bg.webp" alt="" data-glass-backdrop="" draggable="false" />
        <div className="ph-shade" data-glass-backdrop="" />
        <div className="ph-island" />
        <div className="ph-status">
          <span>{hhmm(now)}</span>
          <span className="ph-bat" aria-hidden="true"><i /></span>
        </div>

        <div className="ph-body">
          <div className="ph-hero">
            <div className="ph-time" data-glass-backdrop="text">{hhmm(now)}</div>
            <div className="ph-date" data-glass-backdrop="text">{longDate(now)}</div>
          </div>

          <LiquidGlass as="section" preset="card" className="ph-card" aria-label="Now playing">
            <div className="ph-np">
              <div className="ph-art" style={{ background: t.color }} />
              <div className="ph-meta">
                <b>{t.title}</b>
                <span>{t.artist}</span>
              </div>
              <div className="ph-ctrl">
                <LiquidGlass as="button" type="button" preset="circle" className="ph-btn" aria-label="Previous track" onClick={() => skip(-1)}><Icon name="prev" /></LiquidGlass>
                <LiquidGlass as="button" type="button" preset="circle" className="ph-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((p) => !p)}><Icon name={playing ? 'pause' : 'play'} /></LiquidGlass>
                <LiquidGlass as="button" type="button" preset="circle" className="ph-btn" aria-label="Next track" onClick={() => skip(1)}><Icon name="next" /></LiquidGlass>
              </div>
            </div>
            <div className="ph-bar" role="progressbar" aria-valuemin={0} aria-valuemax={t.len} aria-valuenow={Math.floor(elapsed)}><i style={{ width: `${(elapsed / t.len) * 100}%` }} /></div>
            <div className="ph-times"><span>{mmss(elapsed)}</span><span>-{mmss(t.len - elapsed)}</span></div>
          </LiquidGlass>

          <div className="ph-toggles">
            {TOGGLES.map(([name, icon]) => (
              <LiquidGlass key={name} as="button" type="button" preset="circle" className="ph-toggle" aria-label={name} aria-pressed={on[name]} onClick={() => setOn((o) => ({ ...o, [name]: !o[name] }))}>
                <span data-on={on[name]}><Icon name={icon} /></span>
              </LiquidGlass>
            ))}
          </div>

          <div className="ph-grid">
            {APPS.map(([name, color, icon]) => (
              <button key={name} type="button" className="ph-app" onClick={() => open(name)}>
                <span className="ph-tile" style={{ background: color }} data-glass-backdrop=""><Icon name={icon} /></span>
                <span className="ph-label" data-glass-backdrop="text">{name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="ph-dock">
          <LiquidGlass preset="toolbar" style={{ borderRadius: 'calc(36 * var(--u))' }} className="ph-dockbar">
            {DOCK.map(([name, color, icon]) => (
              <button key={name} type="button" className="ph-app" aria-label={name} onClick={() => open(name)}>
                <span className="ph-tile" style={{ background: color }}><Icon name={icon} /></span>
              </button>
            ))}
          </LiquidGlass>
        </div>

        {toast && (
          <div className="ph-toast" key={toast.n}>
            <LiquidGlass preset="pill" role="status" className="ph-toastpill">{toast.text}</LiquidGlass>
          </div>
        )}
      </div>
    </figure>
  )
}
