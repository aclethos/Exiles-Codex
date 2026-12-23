// The popup that appears beside the cursor when an item is copied (Ctrl+C) in game.
import { useCallback, useEffect, useState } from 'react'
import { ago, money } from '../lib'
import { useFit } from './useFit'
import PadHints from '../components/PadHints'
import type { FilterMatchInfo, FilterQuickAction, ItemPrice, PriceCheckItem, QuickResult } from '../../../shared/types'

/** Trade currency ids as the game names them. */
const CURRENCY: Record<string, string> = { exalted: 'Exalted', divine: 'Divine', chaos: 'Chaos', alch: 'Alchemy', annul: 'Annulment', regal: 'Regal', vaal: 'Vaal', aug: 'Augmentation', transmute: 'Transmutation', mirror: 'Mirror', chance: 'Chance' }
const cur = (c: string) => CURRENCY[c] ?? c.replace(/(^|-)(\w)/g, (_, d: string, x: string) => (d ? ' ' : '') + x.toUpperCase())

const RARITY_CLASS: Record<string, string> = { Magic: 'r-magic', Rare: 'r-rare', Unique: 'r-unique', Currency: 'r-currency', Gem: 'r-gem' }

export default function PricePopup() {
  const [item, setItem] = useState<PriceCheckItem | null>(null)
  const [price, setPrice] = useState<ItemPrice | null | 'loading'>('loading')
  const [priceErr, setPriceErr] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [exact, setExact] = useState(true)
  const [filter, setFilter] = useState<FilterMatchInfo | undefined>()
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [quick, setQuick] = useState<QuickResult | 'loading' | null>(null)
  const [quickErr, setQuickErr] = useState<string | null>(null)
  const ref = useFit<HTMLDivElement>([item, price, msg, filter, picked, quick, quickErr])

  const load = useCallback(async () => {
    const r = await window.poe.price.current()
    if (!r.ok || !r.data) return
    const it = r.data
    setItem(it)
    setFilter(it.filter)
    setMsg(null)
    setQuick(null)
    setQuickErr(null)
    // Rares: tick the mods by default; uniques and the rest search by name or base.
    setPicked(new Set(it.rarity === 'Rare' || it.rarity === 'Magic' ? it.stats.filter((s) => s.kind !== 'implicit').map((s) => s.id) : []))
    setExact(true)
    setPrice('loading')
    setPriceErr(null)
    const p = await window.poe.price.lookup()
    if (p.ok) setPrice(p.data)
    else {
      setPrice(null)
      setPriceErr(p.error)
    }
  }, [])

  useEffect(() => {
    load()
    const off = window.poe.on('price:item', load)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && window.poe.ui.close()
    window.addEventListener('keydown', key)
    return () => {
      off()
      window.removeEventListener('keydown', key)
    }
  }, [load])

  if (!item) return <div ref={ref} className="float-card pc" />
  const gear = ['Normal', 'Magic', 'Rare'].includes(item.rarity)

  const title = item.name ?? item.base
  const toggle = (id: string) => {
    const n = new Set(picked)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setPicked(n)
  }
  const quickSearch = async () => {
    setQuick('loading')
    setQuickErr(null)
    const r = await window.poe.price.quickTrade([...picked], exact)
    if (r.ok) setQuick(r.data)
    else {
      setQuick(null)
      setQuickErr(r.error)
    }
  }
  const statFor = (line: string) => item.stats.find((s) => s.text === line)
  const act = async (a: FilterQuickAction) => {
    setBusy(true)
    const r = await window.poe.price.filterAction(a)
    setBusy(false)
    if (!r.ok) return setMsg({ kind: 'error', text: r.error })
    setFilter(r.data)
    const what = { hide: 'Hidden', highlight: 'Highlighted', show: 'Shown', undo: 'Quick rule removed' }[a]
    setMsg({ kind: 'info', text: `${what}. Saved to ${r.data.file}. The game reads a filter when you pick it in Options, so pick it again to see the change.` })
  }
  return (
    <div ref={ref} className="float-card pc" data-pad-linear>
      <div className={`pc-head ${RARITY_CLASS[item.rarity] ?? ''}`}>
        <div className="pc-title">{title}</div>
        {item.name && <div className="pc-base">{item.base}</div>}
        <button className="close-x small" title="Close (Esc)" onClick={() => window.poe.ui.close()}>
          ×
        </button>
      </div>
      <div className="pc-meta muted small">
        {item.cls} · {item.rarity}
        {item.ilvl > 1 && ` · ilvl ${item.ilvl}`}
        {item.stack && item.stack > 1 && ` · stack ${item.stack}`}
        {item.gemLevel && ` · level ${item.gemLevel}`}
        {item.quality && ` · ${item.quality}% quality`}
        {item.waystoneTier && ` · tier ${item.waystoneTier}`}
        {item.corrupted && <span className="bad"> · corrupted</span>}
      </div>

      {item.recorded && (
        <div className="pc-recorded good small">
          Recorded in Wealth: ×{item.recorded.qty.toLocaleString()}
          {item.recorded.prev !== undefined && item.recorded.prev !== item.recorded.qty && <span className="muted"> (was {item.recorded.prev.toLocaleString()})</span>}
        </div>
      )}

      <div className="pc-price">
        {price === 'loading' ? (
          <span className="muted">Getting the poe.ninja price…</span>
        ) : price ? (
          <>
            <span className="pc-value">{money(price.each, price.divineInExalted)}</span>
            {item.stack && item.stack > 1 && <span className="muted"> each · {money(price.total, price.divineInExalted)} for the stack</span>}
            {price.change !== null && <span className={price.change >= 0 ? 'good' : 'bad'}> · {price.change >= 0 ? '+' : ''}{price.change.toFixed(0)}% this week</span>}
          </>
        ) : (
          <span className="muted">{priceErr ?? ((item.rarity === 'Rare' || item.rarity === 'Magic') && !item.isMap ? 'Rares have no fixed price: search the trade site.' : 'No poe.ninja price for this item.')}</span>
        )}
      </div>

      {item.isMap && (
        <div className="pc-map">
          {item.props.length > 0 && <div className="muted small">{item.props.join(' · ')}</div>}
          {item.danger.length ? (
            <div className="pc-danger">⚠ {item.danger.length} mod{item.danger.length > 1 ? 's' : ''} on your warning list</div>
          ) : (
            item.mods.length > 0 && <div className="good small">No mods from your warning list</div>
          )}
        </div>
      )}

      {item.mods.length > 0 && (gear || item.rarity === 'Unique' || item.isMap || item.stats.length > 0) && (
        <div className="pc-mods">
          {item.mods.map((m, i) => {
            const st = statFor(m)
            const bad = item.danger.includes(m)
            return (
              <label key={i} className={`pc-mod ${bad ? 'danger' : ''} ${st ? '' : 'nostat'}`} title={st ? 'Include in the trade search' : 'No trade filter for this line'}>
                {!item.isMap && <input type="checkbox" disabled={!st} checked={Boolean(st && picked.has(st.id))} onChange={() => st && toggle(st.id)} />}
                <span>{m}</span>
              </label>
            )
          })}
        </div>
      )}

      <div className="row wrap pc-actions">
        <button className="btn small primary" onClick={() => window.poe.price.openTrade([...picked], exact)}>
          Search trade
        </button>
        <button className="btn small" disabled={quick === 'loading'} title="Search without leaving the game: the cheapest listings show here" onClick={quickSearch}>
          Quick search
        </button>
        {gear && item.rarity !== 'Unique' && (
          <label className="small muted pc-exact">
            <input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} /> same base
          </label>
        )}
      </div>

      {quickErr && <div className="bad small pc-quick-msg">{quickErr}</div>}
      {quick === 'loading' && <div className="muted small pc-quick-msg">Searching the trade site…</div>}
      {quick && quick !== 'loading' && (
        <div className="pc-quick">
          {quick.listings.length ? (
            <table>
              <thead>
                <tr>
                  <th>Price</th>
                  <th>ilvl</th>
                  <th>Listed</th>
                  <th>Seller</th>
                </tr>
              </thead>
              <tbody>
                {quick.listings.map((l, i) => (
                  <tr key={i}>
                    <td className="pc-quick-price">{l.amount === null ? '—' : `${l.amount} ${cur(l.currency)}`}</td>
                    <td>{l.ilvl ?? ''}</td>
                    <td className="muted">{l.indexed ? ago(l.indexed) : ''}</td>
                    <td className="ellipsis">
                      <span className={`dot ${l.online ? 'on' : ''}`} />
                      {l.seller}
                      {l.corrupted && <span className="bad"> · corrupted</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="muted small">Nobody online is selling one like this. Untick some mods and search again.</div>
          )}
          <div className="muted small pc-quick-foot">
            {quick.total > quick.listings.length ? `Cheapest ${quick.listings.length} of ${quick.total.toLocaleString()} listed` : `${quick.total} listed`} · Search trade opens them all
          </div>
        </div>
      )}

      <div className="pc-filter">
        <div className="small">
          <span className="muted">Filter </span>
          {filter ? (
            <>
              <b>{filter.file}</b>
              <span className={`vis vis-${filter.vis}`}> {filter.vis === 'Default' ? 'no rule matches (shown)' : filter.vis}</span>
              {filter.rule && <span className="muted"> · {filter.rule}</span>}
            </>
          ) : (
            <span className="muted">none selected in game</span>
          )}
        </div>
        {filter && !filter.online && (
          <div className="row wrap">
            <button className="btn tiny" disabled={busy} onClick={() => act('hide')}>
              Hide this base
            </button>
            <button className="btn tiny" disabled={busy} onClick={() => act('highlight')}>
              Highlight it
            </button>
            {filter.vis === 'Hide' && !filter.ours && (
              <button className="btn tiny" disabled={busy} onClick={() => act('show')}>
                Show it
              </button>
            )}
            {filter.ours && (
              <button className="btn tiny danger" disabled={busy} onClick={() => act('undo')}>
                Remove quick rule
              </button>
            )}
          </div>
        )}
        {filter?.online && <div className="muted small">Online filters can't be changed. Save a copy in the Filters tab to use quick rules.</div>}
        {msg && <div className={`small ${msg.kind === 'error' ? 'bad' : 'good'}`}>{msg.text}</div>}
      </div>
      <PadHints
        items={[
          ['stickL', 'Navigate'],
          ['select', 'Select'],
          ['stickR', 'Scroll'],
          ['back', 'Close']
        ]}
      />
    </div>
  )
}
