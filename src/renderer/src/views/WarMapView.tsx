import { useEffect, useMemo, useState } from 'react'
import { ago, fmt, useLoad } from '../lib'
import { Empty, Notice, Section } from '../components/Ui'
import type { Castle, CastleMap } from '../../../shared/types'

// Faction colours (our own pick; the feed only gives names).
const COLORS: Record<string, string> = { Maraketh: '#d8a64a', Ezomyte: '#5f9fd6', Karui: '#d0503a' }
const color = (f: string): string => COLORS[f] ?? '#9a9087'
const REFRESH = 10 * 60 * 1000
const DAY = 24 * 3600 * 1000

const pct = (v: number): string => `${Math.round(v * 100)}%`
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export default function WarMapView() {
  const settings = useLoad(() => window.poe.settings.get())
  const leagues = useLoad(() => window.poe.ninja.leagues())
  const [league, setLeague] = useState('')
  const [map, setMap] = useState<CastleMap | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sel, setSel] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [account, setAccount] = useState('')
  const [accountErr, setAccountErr] = useState<string | null>(null)
  const [side, setSide] = useState('') // faction for the "bordering" list; '' = yours

  async function load(force = false) {
    setLoading(true)
    const r = await window.poe.castles.get(league, force)
    setLoading(false)
    if (r.ok) {
      setMap(r.data)
      setError(null)
    } else setError(r.error)
  }

  useEffect(() => {
    if (!settings.data) return
    load()
    const t = setInterval(() => load(true), REFRESH)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league, settings.data])

  useEffect(() => {
    if (settings.data) setAccount(settings.data.accountName)
  }, [settings.data])

  async function saveAccount() {
    const r = await window.poe.settings.update({ accountName: account })
    if (r.ok) {
      setAccountErr(null)
      settings.setData(r.data)
    } else setAccountErr(r.error)
  }

  const me = settings.data?.accountName ?? ''
  const castles = map?.castles ?? []
  const byIndex = useMemo(() => new Map(castles.map((c) => [c.index, c])), [castles])

  const factions = useMemo(() => {
    const m = new Map<string, { n: number; strength: number; commanders: number }>()
    for (const c of castles) {
      const f = m.get(c.faction) ?? { n: 0, strength: 0, commanders: 0 }
      f.n++
      f.strength += c.strength
      f.commanders += c.commanders
      m.set(c.faction, f)
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n)
  }, [castles])

  const mine = me ? castles.filter((c) => same(c.account, me)) : []
  const myFaction = mine[0]?.faction ?? ''
  const front = side || myFaction || factions[0]?.[0] || ''

  // Unique edges for the map.
  const edges = useMemo(() => {
    const out: [Castle, Castle][] = []
    for (const c of castles)
      for (const i of c.adjacent) {
        const o = byIndex.get(i)
        if (o && c.index < o.index) out.push([c, o])
      }
    return out
  }, [castles, byIndex])

  // Other-faction castles next to the chosen faction's territory, weakest first.
  const bordering = useMemo(() => {
    if (!front) return []
    const ours = castles.filter((c) => c.faction === front)
    const set = new Set<number>()
    for (const c of ours) for (const i of c.adjacent) if (byIndex.get(i)?.faction !== front) set.add(i)
    return [...set].map((i) => byIndex.get(i)!).filter(Boolean).sort((a, b) => a.strength - b.strength || a.commanders - b.commanders)
  }, [castles, byIndex, front])

  const recent = useMemo(() => [...castles].sort((a, b) => b.captured - a.captured).slice(0, 10), [castles])
  const lastDay = castles.filter((c) => Date.now() - c.captured < DAY).length

  const query = q.trim().toLowerCase()
  const matches = (c: Castle): boolean => !query || c.account.toLowerCase().includes(query)

  // Map geometry: grid units -> svg units.
  const xs = castles.map((c) => c.x)
  const ys = castles.map((c) => c.y)
  const minX = Math.min(...xs, 0)
  const maxX = Math.max(...xs, 0)
  const minY = Math.min(...ys, 0)
  const maxY = Math.max(...ys, 0)
  const U = 20
  const pad = 14
  const px = (c: Castle): number => (c.x - minX) * U + pad
  const py = (c: Castle): number => (c.y - minY) * U + pad
  const W = (maxX - minX) * U + pad * 2
  const H = (maxY - minY) * U + pad * 2
  const radius = (c: Castle): number => 3.5 + 1.25 * Math.log10(1 + c.commanders)

  const focus = byIndex.get(hover ?? sel ?? -1) ?? null
  const near = new Set(focus?.adjacent ?? [])

  const leagueList = leagues.data ?? []

  return (
    <>
      <div className="row">
        <select className="input grow" value={league || map?.league || ''} onChange={(e) => setLeague(e.target.value)}>
          {map && !leagueList.some((l) => l.name === map.league) && <option value={map.league}>{map.league}</option>}
          {leagueList.map((l) => (
            <option key={l.name} value={l.name}>
              {l.displayName}
              {l.current ? '' : ' (previous)'}
            </option>
          ))}
        </select>
        <button className="btn small" disabled={loading} onClick={() => load(true)}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error && <Notice kind="error">{error}</Notice>}

      {map && (
        <>
          <div className="tiles war-tiles">
            {factions.map(([f, s]) => (
              <div key={f} className="tile">
                <div className="tile-label">
                  <span className="war-dot" style={{ background: color(f) }} /> {f}
                </div>
                <div className="tile-value">{s.n} castles</div>
                <div className="muted small">
                  avg strength {pct(s.strength / s.n)} · {fmt(s.commanders, 0)} commanders
                </div>
              </div>
            ))}
          </div>
          <div className="muted small war-updated">
            GGG updated {map.lastUpdate ? ago(map.lastUpdate) : '—'} · checked {ago(map.fetchedAt)} · {lastDay} captures in the last 24h
          </div>

          <Section
            title="War Map"
            right={<input className="input war-search" placeholder="Search account" value={q} onChange={(e) => setQ(e.target.value)} />}
          >
            {castles.length === 0 ? (
              <Empty>The feed has no castles for this league.</Empty>
            ) : (
              <>
                <svg className="war-map" data-pad-zone="Castles" viewBox={`0 0 ${W} ${H}`} onMouseLeave={() => setHover(null)}>
                  {edges.map(([a, b]) => {
                    const hot = focus && (a.index === focus.index || b.index === focus.index)
                    const front = a.faction !== b.faction
                    return (
                      <line
                        key={`${a.index}-${b.index}`}
                        x1={px(a)}
                        y1={py(a)}
                        x2={px(b)}
                        y2={py(b)}
                        className={`war-edge${front ? ' front' : ''}${hot ? ' hot' : ''}`}
                      />
                    )
                  })}
                  {castles.map((c) => {
                    const r = radius(c)
                    const dim = (query && !matches(c)) || (focus && focus.index !== c.index && !near.has(c.index))
                    const isMine = me && same(c.account, me)
                    return (
                      <g
                        key={c.index}
                        className={`war-castle${dim ? ' dim' : ''}${sel === c.index ? ' sel' : ''}`}
                        onMouseEnter={() => setHover(c.index)}
                        onClick={() => setSel(sel === c.index ? null : c.index)}
                      >
                        {isMine && <circle cx={px(c)} cy={py(c)} r={r + 3.5} className="war-mine" />}
                        <circle cx={px(c)} cy={py(c)} r={r} fill={color(c.faction)} fillOpacity={0.35 + 0.65 * c.strength} stroke="#000" strokeWidth={1} />
                      </g>
                    )
                  })}
                </svg>
                <div className="war-legend muted small">
                  Dot size = commanders · brightness = strength · red lines = faction borders
                  {me ? ' · gold ring = your castles' : ''}. Layout follows the feed's grid; it may be flipped compared to the in-game map.
                </div>
                {focus ? (
                  <CastleCard c={focus} byIndex={byIndex} me={me} onPick={setSel} />
                ) : (
                  <Empty>Hover or click a castle for details.</Empty>
                )}
              </>
            )}
          </Section>

          <Section title="Your Castles">
            <div className="row">
              <input
                className="input grow"
                placeholder="Account name, e.g. Name#1234"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && saveAccount()}
              />
              <button className="btn small" disabled={account.trim() === me} onClick={saveAccount}>
                Save
              </button>
            </div>
            {accountErr && <Notice kind="error">{accountErr}</Notice>}
            {!me ? (
              <Empty>Enter your account name to highlight your castles.</Empty>
            ) : mine.length === 0 ? (
              <Empty>{me} holds no castles right now.</Empty>
            ) : (
              <CastleTable list={mine} onPick={setSel} byIndex={byIndex} showAccount={false} />
            )}
          </Section>

          <Section
            title="Weakest Bordering Castles"
            right={
              <select className="input war-side" value={front} onChange={(e) => setSide(e.target.value)}>
                {factions.map(([f]) => (
                  <option key={f} value={f}>
                    Next to {f}
                  </option>
                ))}
              </select>
            }
          >
            {bordering.length === 0 ? <Empty>No enemy castles border {front}.</Empty> : <CastleTable list={bordering.slice(0, 12)} onPick={setSel} byIndex={byIndex} />}
          </Section>

          <Section title="Recent Captures">
            <CastleTable list={recent} onPick={setSel} byIndex={byIndex} />
          </Section>
        </>
      )}
    </>
  )
}

function CastleCard({ c, byIndex, me, onPick }: { c: Castle; byIndex: Map<number, Castle>; me: string; onPick: (i: number) => void }) {
  return (
    <div className="war-card">
      <div className="war-card-head">
        <span className="war-dot" style={{ background: color(c.faction) }} />
        <span className="bright">Castle {c.index + 1}</span>
        <span className="muted"> · {c.faction}</span>
        {me && same(c.account, me) && <span className="good"> · yours</span>}
      </div>
      <div className="war-stats">
        <span>
          Held by <span className="bright">{c.account || '—'}</span>
        </span>
        <span>Strength {pct(c.strength)}</span>
        <span>{fmt(c.commanders, 0)} commanders</span>
        <span>Captured {c.captured ? ago(c.captured) : '—'}</span>
        {c.flags.length > 0 && <span>{c.flags.join(', ')}</span>}
      </div>
      <div className="war-near">
        Neighbours:{' '}
        {c.adjacent.map((i) => {
          const o = byIndex.get(i)
          if (!o) return null
          return (
            <button key={i} className="chip" onClick={() => onPick(i)} title={`${o.account} · strength ${pct(o.strength)}`}>
              <span className="war-dot" style={{ background: color(o.faction) }} /> {i + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function CastleTable({ list, onPick, showAccount = true }: { list: Castle[]; onPick: (i: number) => void; byIndex: Map<number, Castle>; showAccount?: boolean }) {
  return (
    <table className="table war-table">
      <thead>
        <tr>
          <th>Castle</th>
          {showAccount && <th>Held by</th>}
          <th className="num">Strength</th>
          <th className="num">Cmdrs</th>
          <th className="num">Captured</th>
        </tr>
      </thead>
      <tbody>
        {list.map((c) => (
          <tr key={c.index} onClick={() => onPick(c.index)}>
            <td>
              <span className="war-dot" style={{ background: color(c.faction) }} /> {c.index + 1} <span className="muted small">{c.faction}</span>
            </td>
            {showAccount && <td>{c.account}</td>}
            <td className="num">{pct(c.strength)}</td>
            <td className="num">{fmt(c.commanders, 0)}</td>
            <td className="num muted">{c.captured ? ago(c.captured) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
