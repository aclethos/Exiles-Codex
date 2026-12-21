// Prices drawn over the in-game stash grid. Drag the window onto the grid once (corners on the
// grid's corners), pick the tab, then Lock so clicks go through to the game.
import { useEffect, useState } from 'react'
import { ago, money, useLoad } from '../lib'
import { useClickThrough } from './useClickThrough'
import { useRelease } from './useRelease'
import Grip from './Grip'
import type { StashOverlayPrefs } from '../../../shared/types'

export default function StashOverlay() {
  const layout = useLoad(() => window.poe.stash.layout(), ['stash:changed'])
  const [prefs, setPrefs] = useState<StashOverlayPrefs | null>(null)
  const [locked, setLocked] = useState(false)
  useClickThrough(locked)
  useRelease()

  useEffect(() => {
    window.poe.stash.prefs().then((r) => r.ok && setPrefs(r.data))
  }, [])
  const save = (p: StashOverlayPrefs) => {
    setPrefs(p)
    window.poe.stash.setPrefs(p)
  }

  const L = layout.data
  if (!prefs) return null
  const tab = L?.tabs.includes(prefs.tab) ? prefs.tab : (L?.tabs[0] ?? '')
  const cells = (L?.cells ?? []).filter((c) => c.tab === tab && (c.total ?? 0) >= prefs.minValue)
  const n = prefs.grid
  const tabTotal = (L?.cells ?? []).filter((c) => c.tab === tab).reduce((s, c) => s + (c.total ?? 0), 0)

  return (
    <div className={`stash-ov ${locked ? 'locked' : ''}`}>
      <div className="stash-bar" data-grab>
        <select className="input small" value={tab} onChange={(e) => save({ ...prefs, tab: e.target.value })}>
          {!L?.tabs.length && <option value="">No tabs synced</option>}
          {L?.tabs.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select className="input small" value={n} title="Normal tab 12×12, quad tab 24×24" onChange={(e) => save({ ...prefs, grid: Number(e.target.value) as 12 | 24 })}>
          <option value={12}>12×12</option>
          <option value={24}>24×24 quad</option>
        </select>
        <label className="small muted" title="Hide labels worth less than this (exalted)">
          min <input className="input small num" type="number" min={0} value={prefs.minValue} onChange={(e) => save({ ...prefs, minValue: Number(e.target.value) })} /> ex
        </label>
        <span className="grow" />
        {L && <span className="small gold">{money(tabTotal, L.divineInExalted)}</span>}
        <button className="btn tiny" title={locked ? 'Catch clicks again to move or resize' : 'Let clicks go through to the game'} onClick={() => setLocked(!locked)}>
          {locked ? 'Unlock' : 'Lock'}
        </button>
        <button className="close-x small" title="Close" onClick={() => window.poe.ui.close()}>
          ×
        </button>
      </div>
      <div className="stash-grid" style={{ backgroundSize: `${100 / n}% ${100 / n}%` }}>
        {!locked && !cells.length && (
          <div className="stash-help small">
            {layout.error
              ? layout.error
              : !L?.syncedAt
                ? 'No item positions yet. Sync your public tabs with the browser extension (reload the extension first if it was installed before this update).'
                : 'Drag this window so the grid lines sit on the stash grid, choose the tab, then press Lock.'}
          </div>
        )}
        {cells.map((c, i) => (
          <div
            key={i}
            className={`stash-cell ${L && (c.total ?? 0) >= L.divineInExalted ? 'hi' : ''}`}
            style={{ left: `${(c.x / n) * 100}%`, top: `${(c.y / n) * 100}%`, width: `${(c.w / n) * 100}%`, height: `${(c.h / n) * 100}%` }}
            title={`${c.name}${c.qty > 1 ? ` ×${c.qty}` : ''}: ${money(c.each ?? 0, L!.divineInExalted)} each`}
          >
            <span>{money(c.total ?? 0, L!.divineInExalted).replace(' ', '\u00a0')}</span>
          </div>
        ))}
      </div>
      {L?.syncedAt && !locked && <div className="stash-foot small muted" data-grab>Synced {ago(L.syncedAt)}</div>}
      {!locked && <Grip />}
    </div>
  )
}
