// Affinity calculator, for the jewel Pale Sovereign's Demand: it grants a Lesser, a Moderate and at times a
// Greater affinity, and each equipped item with a modifier of an affinity's tag unlocks its next bonus.
// Starts from the jewel in the build; any other affinity can be tried out.
import { useEffect, useMemo, useState } from 'react'
import GameSelect from './GameSelect'
import type { Affinity, AffinityInfo } from '../../../shared/types'

const TIERS = ['Lesser', 'Moderate', 'Greater'] as const
type Tier = (typeof TIERS)[number]
type Picks = Partial<Record<Tier, string>> // '' is none; missing follows the jewel
export interface Worn { label: string; name: string; text: string }

const title = (s: string) => s.replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase())
const short = (a: Affinity) => title(a.name.replace(/^\w+ /, '').replace(/ affinity$/, ''))
const tierOf = (a: Affinity) => title(a.name.split(' ')[0]) as Tier
const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

function saved(key: string): Picks {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}) as Picks
  } catch {
    return {}
  }
}

/** worn: the equipped items (one weapon set; no flasks, charms or jewels). jewels: texts of the build's jewels. */
export default function Affinities({ file, worn, jewels }: { file: string; worn: Worn[]; jewels: string[] }) {
  const key = `affinities:${file}`
  const [picks, setPicks] = useState<Picks>(() => saved(key))
  const [got, setGot] = useState<{ asked: string; info: AffinityInfo } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const asked = JSON.stringify(worn.map((w) => w.text))

  useEffect(() => {
    let live = true
    void window.poe.sim.affinities(JSON.parse(asked) as string[]).then((r) => {
      if (!live) return
      if (r.ok) setGot({ asked, info: r.data })
      setErr(r.ok ? null : r.error)
    })
    return () => {
      live = false
    }
  }, [asked])

  const mine = useMemo(() => {
    const out: Picks = {}
    const jewel = jewels.find((t) => /Pale Sovereign's Demand/i.test(t))
    for (const m of jewel?.matchAll(/^(?:\{[^}]*\})*\s*Grants ((Lesser|Moderate|Greater) .+? Affinity)\b/gim) ?? []) out[title(m[2].toLowerCase()) as Tier] = m[1].toLowerCase()
    return out
  }, [jewels])
  const info = got?.asked === asked ? got.info : null

  function pick(next: Picks) {
    setPicks(next)
    if (Object.keys(next).length) localStorage.setItem(key, JSON.stringify(next))
    else localStorage.removeItem(key)
  }
  /** The items an affinity counts, with the modifiers that make them count. */
  const matching = (tag: string) =>
    worn.flatMap((w, i) => {
      const lines = (info?.items[i]?.mods ?? []).filter((m) => m.tags.split(' ').includes(tag)).map((m) => m.line)
      return lines.length ? [{ ...w, lines }] : []
    })
  const list = got?.info.list ?? []
  const counts = new Map([...new Set(list.map((a) => a.tag))].map((t) => [t, matching(t).length]))
  const unknown = worn.flatMap((w, i) => (info?.items[i]?.mods ?? []).filter((m) => !m.known).map((m) => `${w.label}: ${m.line}`))
  const unread = worn.filter((_, i) => info?.items[i]?.ok === false).map((w) => w.label)
  const changed = Object.keys(picks).length > 0
  const hasJewel = Object.keys(mine).length > 0

  return (
    <div className="aff">
      <div className="inv-jewels-head">
        Affinities <span className="muted small">{hasJewel ? (changed ? 'trying other affinities' : "from your Pale Sovereign's Demand") : "for the jewel Pale Sovereign's Demand"}</span>
        {changed && (
          <button className="btn tiny" onClick={() => pick({})}>{hasJewel ? 'Use my jewel' : 'Clear'}</button>
        )}
      </div>
      {err && <div className="muted small">Could not work out affinities: {err}</div>}
      {!got && !err && <div className="muted small">Reading your gear…</div>}
      {got && (
        <div className="aff-row">
          {TIERS.map((tier) => {
            const value = picks[tier] ?? mine[tier] ?? ''
            const a = list.find((x) => x.name === value)
            const on = a ? matching(a.tag) : []
            const missing = a ? worn.filter((w) => !on.some((o) => o.label === w.label)).map((w) => w.label) : []
            const options = list
              .filter((x) => tierOf(x) === tier)
              .sort((x, y) => (counts.get(y.tag) ?? 0) - (counts.get(x.tag) ?? 0) || short(x).localeCompare(short(y)))
              .map((x) => ({ value: x.name, label: short(x), note: `${title(x.tag)} · ${items(counts.get(x.tag) ?? 0)}` }))
            return (
              <div key={tier} className="aff-card">
                <div className="aff-tier">{tier}</div>
                <GameSelect value={value} groups={[{ label: '', options }]} placeholder="Pick an affinity…" empty="None" title={`${tier} affinity. The ones most of your items count for come first.`} onChange={(v) => pick({ ...picks, [tier]: v })} />
                {a && info && (
                  <>
                    <div className="aff-count">
                      <b>{Math.min(on.length, a.lines.length)}</b> of {a.lines.length} bonuses <span className="muted small">{items(on.length)} with {title(a.tag)}</span>
                    </div>
                    <ol className="aff-lines">
                      {a.lines.map((l, i) => (
                        <li key={i} className={i < on.length ? 'on' : i === on.length ? 'next' : ''}>{l}</li>
                      ))}
                    </ol>
                    {on.length < a.lines.length && (
                      <div className="aff-next">Next bonus: 1 more item with {title(a.tag)}{missing.length ? <span className="muted">. Without it now: {missing.join(', ')}</span> : null}</div>
                    )}
                    {on.length > 0 && (
                      <div className="aff-items">
                        {on.map((o) => (
                          <div key={o.label} title={o.name}>
                            <span>{o.label}</span> {o.lines.join(' · ')}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}
      {unread.length > 0 && <div className="muted small">Not counted, as the item text could not be read: {unread.join(', ')}</div>}
      {unknown.length > 0 && <div className="muted small" title={unknown.join('\n')}>{unknown.length} {unknown.length === 1 ? 'modifier has' : 'modifiers have'} no known tag, so not counted (point here to see which)</div>}
    </div>
  )
}
