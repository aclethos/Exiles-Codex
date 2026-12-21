import { useEffect, useState } from 'react'
import { ago, fmt, money, useLoad } from '../lib'
import { Empty, Notice, Section } from '../components/Ui'
import type { PriceTable } from '../../../shared/types'

export default function EconomyView() {
  const settings = useLoad(() => window.poe.settings.get())
  const leagues = useLoad(() => window.poe.ninja.leagues())
  const cats = useLoad(() => window.poe.ninja.categories())
  const [league, setLeague] = useState('') // '' = use the configured/current league
  const [type, setType] = useState('Currency')
  const [table, setTable] = useState<PriceTable | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')

  async function load(force = false) {
    setLoading(true)
    const r = await window.poe.ninja.category(league, type, force)
    setLoading(false)
    if (r.ok) {
      setTable(r.data)
      setError(null)
    } else setError(r.error)
  }

  useEffect(() => {
    if (settings.data) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league, type, settings.data])

  const div = table?.divineInExalted ?? 0
  const lines = (table?.lines ?? []).filter((l) => `${l.name} ${l.baseType ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const isUnique = cats.data?.find((c) => c.type === type)?.source === 'stash'

  return (
    <>
      <div className="row">
        <select className="input grow" value={league || table?.league || ''} onChange={(e) => setLeague(e.target.value)}>
          {(leagues.data ?? []).map((l) => (
            <option key={l.name} value={l.name}>
              {l.displayName}
              {l.current ? '' : ' (previous)'}
            </option>
          ))}
        </select>
        <select className="input grow" value={type} onChange={(e) => setType(e.target.value)}>
          {(cats.data ?? []).map((c) => (
            <option key={c.type} value={c.type}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {div > 0 && (
        <div className="tiles">
          <div className="tile">
            <div className="tile-label">Divine Orb</div>
            <div className="tile-value">{fmt(div, 0)} ex</div>
          </div>
          <div className="tile">
            <div className="tile-label">Items</div>
            <div className="tile-value">{table?.lines.length}</div>
          </div>
          <div className="tile">
            <div className="tile-label">Updated</div>
            <div className="tile-value">{table ? ago(table.fetchedAt) : '—'}</div>
          </div>
        </div>
      )}

      <Section
        title={cats.data?.find((c) => c.type === type)?.label ?? type}
        right={
          <button className="btn small" disabled={loading} onClick={() => load(true)}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        }
      >
        {error && <Notice kind="error">{error}</Notice>}
        {table && (
          <>
            <input className="input" style={{ width: '100%', marginBottom: 8 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
            {lines.length === 0 && <Empty>{table.lines.length ? 'No matches.' : 'poe.ninja has no data for this category in this league.'}</Empty>}
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Value</th>
                  <th className="num">7d</th>
                  <th className="num">{isUnique ? 'Listed' : 'Volume'}</th>
                </tr>
              </thead>
              <tbody>
                {lines.slice(0, 300).map((l) => (
                  <tr key={`${l.id}|${l.variant ?? ''}|${l.corrupted}`}>
                    <td>
                      <div className="item-cell">
                        {l.icon && <img className="icon" src={l.icon} alt="" />}
                        <div>
                          <div className={isUnique ? 'unique' : ''}>{l.name}</div>
                          {(l.variant || l.baseType) && (
                            <div className="muted small">
                              {l.variant ?? l.baseType}
                              {l.corrupted && <span className="bad"> · corrupted</span>}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="num">{money(l.exaltedValue, div)}</td>
                    <td className={`num ${l.change == null ? '' : l.change >= 0 ? 'good' : 'bad'}`}>{l.change == null ? '—' : `${l.change >= 0 ? '+' : ''}${fmt(l.change, 0)}%`}</td>
                    <td className="num muted">{l.volume == null ? '—' : fmt(l.volume, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Section>
      <Notice>
        PoE2 prices come from GGG's hourly Currency Exchange data (uniques from stash listings), so they can trail the market by an hour or two.
      </Notice>
    </>
  )
}
