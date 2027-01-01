// The build's skills drawn like the game's skills panel: a bar with the skill's name and level range,
// over a strip of sockets (the skill gem, then up to five supports). Gem icons are the game's own art.
// With edit on, the sockets open a searchable gem menu and the level range can be typed.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BuildSkill, GemData, GemInfo, LevelInterval, SimSpirit } from '../../../shared/types'
import spiritIcon from '../assets/game/spirit.png'

/** Spirit for the panel: worked out by Path of Building from the saved build. */
export type SpiritView = { state: 'loading' } | { state: 'stale' } | { state: 'error'; message: string } | ({ state: 'ok' } & SimSpirit)
import { isMeta, supportProblem } from '../../../shared/gemRules'
import { gemName } from '../lib'

const ICONS = import.meta.glob('../assets/game/gems/*.{png,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const tail = (id: string) => id.split('/').pop() ?? id
/** The icon for a gem id ("…/Gem/" and "…/Gems/" both appear in build files). */
export const gemIcon = (id: string): string | undefined => ICONS[`../assets/game/gems/${tail(id)}.jpg`] ?? ICONS[`../assets/game/gems/${tail(id)}.png`]
const ATTR = [
  { c: 'r', label: 'Str' },
  { c: 'g', label: 'Dex' },
  { c: 'b', label: 'Int' }
] as const
const SOCKETS = 5
// Measured in the 840×190 row art: socket centres, and the gem's radius inside each socket.
const ROW_W = 840
const SUP_CX = [242.5, 361, 479, 597.5, 716]
/** half the size of the support socket art as laid over the row (its gold ring meets the socket edge) */
const SUP_R = 50
/** Left edge (% of the bar) of each support socket. */
const SUP_X = SUP_CX.map((cx) => ((cx - SUP_R) / ROW_W) * 100)

type Menu = { row: number; socket: number } // socket -1 = the skill gem

export default function SkillPanel({ skills, gems, edit, onChange, spirit }: { skills: BuildSkill[]; gems: GemData | null; edit: boolean; onChange: (s: BuildSkill[]) => void; spirit?: SpiritView }) {
  const all = useMemo(() => [...(gems?.skills ?? []), ...(gems?.supports ?? [])], [gems])
  const byTail = useMemo(() => new Map(all.map((g) => [tail(g.id), g])), [all])
  const info = (id: string) => byTail.get(tail(id))
  const name = (id: string) => info(id)?.name ?? gemName(id)
  const count = (ids: string[]) => Object.fromEntries(ATTR.map((a) => [a.c, ids.filter((id) => info(id)?.color === a.c).length]))
  const skillCount = count(skills.map((s) => s.id))
  const supCount = count(skills.flatMap((s) => (s.support_skills ?? []).map((x) => x.id)))
  const [menu, setMenu] = useState<Menu | null>(null)
  useEffect(() => {
    if (!edit) setMenu(null)
  }, [edit])
  const set = (i: number, s: BuildSkill) => onChange(skills.map((x, j) => (j === i ? s : x)))

  /** What fits the socket that's open: skills for the skill socket, else supports this skill can take. */
  const options = (m: Menu): GemInfo[] => {
    if (!gems) return []
    const offered = gems.skills.filter((g) => !g.gone)
    if (m.socket < 0 || m.row >= skills.length) return offered
    const s = skills[m.row]
    const skill = info(s.id)
    const others = (s.support_skills ?? []).filter((_, k) => k !== m.socket).map((x) => info(x.id)).filter((x): x is GemInfo => Boolean(x))
    const pool = [...gems.supports, ...(isMeta(skill) ? offered.filter((g) => g.id !== s.id) : [])]
    return pool.filter((g) => !supportProblem(g, skill, others))
  }
  const pick = (m: Menu, g: GemInfo) => {
    if (m.row >= skills.length) onChange([...skills, { id: g.id, support_skills: [] }])
    else if (m.socket < 0) set(m.row, { ...skills[m.row], id: g.id })
    else {
      const sups = [...(skills[m.row].support_skills ?? [])]
      if (m.socket < sups.length) sups[m.socket] = { ...sups[m.socket], id: g.id }
      else sups.push({ id: g.id })
      set(m.row, { ...skills[m.row], support_skills: sups })
    }
    setMenu(null)
  }
  const remove = (m: Menu) => {
    if (m.socket < 0) onChange(skills.filter((_, j) => j !== m.row))
    else set(m.row, { ...skills[m.row], support_skills: (skills[m.row].support_skills ?? []).filter((_, k) => k !== m.socket) })
    setMenu(null)
  }
  const isOpen = (row: number, socket: number) => menu?.row === row && menu.socket === socket

  const rows = edit ? [...skills, null] : skills
  return (
    <div className={`sk-panel${edit ? ' editing' : ''}`}>
      <div className="sk-capacity">
        <div className="sk-cap-title">Gems in this build</div>
        <div>
          Skill gems: <Attrs n={skillCount} />
        </div>
        <div>
          Support gems: <Attrs n={supCount} />
        </div>
        {spirit && <SpiritLine s={spirit} />}
      </div>
      {rows.map((s, i) => {
        const icon = s && gemIcon(s.id)
        const sups = s?.support_skills ?? []
        const socket = (k: number) => {
          const sup = sups[k]
          const si = sup && gemIcon(sup.id)
          // Sockets past the first empty one aren't usable yet.
          const usable = edit && s && k <= sups.length
          return (
            <span
              key={k}
              className={`sk-sup${usable ? ' can' : ''}${sup ? ` filled c-${info(sup.id)?.color ?? 'w'}` : ''}${isOpen(i, k) ? ' open' : ''}`}
              style={{ left: `${SUP_X[Math.min(k, SOCKETS - 1)]}%` }}
              title={sup ? name(sup.id) : usable ? 'Add a support' : 'Empty socket'}
              onClick={usable ? () => setMenu(isOpen(i, k) ? null : { row: i, socket: k }) : undefined}
            >
              {sup && <span className="sk-img" style={si ? { backgroundImage: `url(${si})` } : undefined} />}
              {sup && !si && <span className="sk-sup-name">{name(sup.id).slice(0, 2)}</span>}
              {usable && !sup && <span className="sk-plus">+</span>}
            </span>
          )
        }
        return (
          <div key={i} className={`sk-row${s ? '' : ' add'}`}>
            <div className="sk-bar">
              <span className="sk-name">{s ? name(s.id) : 'Add a skill'}</span>
              {s && (edit ? <LevelEdit value={s.level_interval} onChange={(v) => set(i, { ...s, level_interval: v })} /> : s.level_interval && <span className="sk-level">Lvl {s.level_interval[0]}{s.level_interval[1] > 0 ? `–${s.level_interval[1]}` : '+'}</span>)}
              <span
                className={`sk-gem${edit ? ' can' : ''}${s ? ' filled' : ''}${isOpen(i, -1) ? ' open' : ''}`}
                title={s ? name(s.id) : 'Pick a skill gem'}
                onClick={edit ? () => setMenu(isOpen(i, -1) ? null : { row: i, socket: -1 }) : undefined}
              >
                {s && <span className="sk-img" style={icon ? { backgroundImage: `url(${icon})` } : undefined} />}
                {edit && !s && <span className="sk-plus big">+</span>}
              </span>
              {s && Array.from({ length: Math.max(SOCKETS, sups.length) }, (_, k) => socket(k))}
              {menu?.row === i && (
                <GemMenu
                  left={menu.socket < 0 ? 7 : SUP_X[Math.min(menu.socket, SOCKETS - 1)]}
                  options={options(menu)}
                  loading={!gems}
                  placeholder={menu.socket < 0 ? 'Search skill gems…' : 'Search supports…'}
                  removeLabel={!s ? undefined : menu.socket < 0 ? 'Remove this skill' : sups[menu.socket] ? 'Remove this support' : undefined}
                  onPick={(g) => pick(menu, g)}
                  onRemove={() => remove(menu)}
                  onClose={() => setMenu(null)}
                />
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Attrs({ n }: { n: Record<string, number> }) {
  return (
    <>
      {ATTR.map((a, i) => (
        <span key={a.c}>
          <span className={`sk-attr c-${a.c}`}>{a.label}</span> ({n[a.c]}){i < ATTR.length - 1 ? ', ' : ''}
        </span>
      ))}
    </>
  )
}

/** The level range box in edit mode: from and to (to empty = no upper level). */
function LevelEdit({ value, onChange }: { value?: LevelInterval; onChange: (v: LevelInterval | undefined) => void }) {
  const [from, setFrom] = useState(value ? String(value[0]) : '')
  const [to, setTo] = useState(value && value[1] > 0 ? String(value[1]) : '')
  useEffect(() => {
    setFrom(value ? String(value[0]) : '')
    setTo(value && value[1] > 0 ? String(value[1]) : '')
  }, [value?.[0], value?.[1]])
  const save = (f: string, t: string) => {
    const a = Math.max(1, Math.min(100, Number(f) || 0))
    const b = Math.min(100, Number(t) || 0)
    if (!f.trim()) return onChange(undefined)
    onChange([a, b > 0 ? Math.max(a, b) : 0] as LevelInterval)
  }
  return (
    <span className="sk-level edit" title="Levels this skill is used at (leave the second empty for no end)">
      Lvl
      <input inputMode="numeric" value={from} placeholder="1" onChange={(e) => setFrom(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => save(from, to)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />–
      <input inputMode="numeric" value={to} placeholder="100" onChange={(e) => setTo(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => save(from, to)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </span>
  )
}

// Tiers go by the uncut gem that makes them (supports I–V, skills I–XIV); what no uncut gem makes comes after.
type Tier = 'all' | number | 'lineage' | 'unique' | 'ascendancy' | 'other'
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX']
const LAST: Tier[] = ['lineage', 'ascendancy', 'unique', 'other']
const LAST_LABEL: Record<string, string> = { lineage: 'Lineage', unique: 'Uniques', ascendancy: 'Ascendancy', other: 'Other' }
const rank = (t: Tier) => (typeof t === 'number' ? t : 100 + LAST.indexOf(t))
const tierLabel = (t: Tier) => (typeof t === 'number' ? ROMAN[t] ?? String(t) : LAST_LABEL[t])
const tierTitle = (t: Tier) => (typeof t === 'number' ? `Tier ${tierLabel(t)}` : t === 'lineage' ? 'Lineage supports' : LAST_LABEL[t])

/** A searchable list of gems under a socket: type to filter, arrows + Enter, Esc closes. */
function GemMenu({
  left,
  options,
  loading,
  placeholder,
  removeLabel,
  onPick,
  onRemove,
  onClose
}: {
  left: number
  options: GemInfo[]
  loading: boolean
  placeholder: string
  removeLabel?: string
  onPick: (g: GemInfo) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const [tier, setTier] = useState<Tier>('all')
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const supports = options.some((o) => o.kind === 'support')
  // A meta gem's sockets also take skills; among supports those stay under Other, not in the supports' tiers.
  const tierOf = (g: GemInfo): Tier => (supports && g.kind !== 'support' ? 'other' : g.tier ?? (g.lineage ? 'lineage' : g.from ?? 'other'))
  const tiers = useMemo(() => [...new Set(options.map(tierOf))].sort((a, b) => rank(a) - rank(b)), [options])
  // Gems come grouped by tier; a search keeps that order.
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    let xs = tier === 'all' ? options : options.filter((o) => tierOf(o) === tier)
    if (s) xs = [...xs.filter((o) => o.name.toLowerCase().startsWith(s)), ...xs.filter((o) => !o.name.toLowerCase().startsWith(s) && o.name.toLowerCase().includes(s))]
    return [...xs].sort((a, b) => rank(tierOf(a)) - rank(tierOf(b)))
  }, [q, options, tier])
  useEffect(() => setHi(0), [q, tier])
  useEffect(() => {
    list.current?.querySelector(`[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hi])
  useEffect(() => {
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!box.current?.contains(t) && !t.closest('.sk-gem, .sk-sup')) onClose()
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [onClose])
  return (
    <div ref={box} className="sk-menu" style={{ left: `${Math.min(left, 52)}%` }}>
      <input
        className="input"
        autoFocus
        placeholder={placeholder}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setHi((h) => Math.min(h + 1, shown.length - 1)))
          else if (e.key === 'ArrowUp') (e.preventDefault(), setHi((h) => Math.max(h - 1, 0)))
          else if (e.key === 'Enter' && shown[hi]) (e.preventDefault(), onPick(shown[hi]))
          else if (e.key === 'Escape') onClose()
        }}
      />
      {tiers.length > 1 && (
        // All and the numbers, then the named groups; each row fills the width evenly
        [['all' as Tier, ...tiers.filter((t) => typeof t === 'number')], tiers.filter((t) => typeof t !== 'number')].map((row, i) => (
          <div key={i} className="sk-tiers">
            {row.map((t) => (
              <button key={t} className={`sk-tier${tier === t ? ' on' : ''}`} title={t === 'all' ? undefined : tierTitle(t)} onClick={() => setTier(tier === t ? 'all' : t)}>
                {t === 'all' ? 'All' : tierLabel(t)}
              </button>
            ))}
          </div>
        ))
      )}
      {removeLabel && (
        <button className="btn tiny danger sk-menu-remove" onClick={onRemove}>
          {removeLabel}
        </button>
      )}
      <ul ref={list}>
        {loading && <li className="muted">Loading gems…</li>}
        {!loading && !shown.length && <li className="muted">{options.length ? 'Nothing matches' : 'No other supports fit this skill'}</li>}
        {shown.map((g, i) => {
          const ic = gemIcon(g.id)
          const head = i === 0 || tierOf(shown[i - 1]) !== tierOf(g) ? tierTitle(tierOf(g)) : null
          return [
            head && (
              <li key={'h' + i} className="sk-menu-head">
                {head}
              </li>
            ),
            <li key={g.id} data-i={i} className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onMouseDown={(e) => (e.preventDefault(), onPick(g))}>
              <span className={`sk-menu-icon${g.kind === 'support' ? ' round' : ''}`} style={ic ? { backgroundImage: `url(${ic})` } : undefined} />
              <span className={`sk-menu-name c-${g.color}`}>{g.name}</span>
              {g.kind === 'spirit' && <span className="muted small">spirit</span>}
            </li>
          ]
        })}
      </ul>
    </div>
  )
}

/** "Spirit required in this build", with the game's Spirit icon; each skill's share on hover. */
function SpiritLine({ s }: { s: SpiritView }) {
  const short = s.state === 'ok' && s.total !== undefined && s.required > s.total
  const tip =
    s.state === 'ok'
      ? [...s.list.map((x) => `${x.name}: ${x.cost}`), s.total !== undefined ? `Spirit at this level with the simulator's gear: ${s.total}` : ''].filter(Boolean).join('\n')
      : s.state === 'error'
        ? s.message
        : undefined
  return (
    <div className="sk-spirit" title={tip}>
      <img src={spiritIcon} alt="" />
      <span className="sk-spirit-label">Spirit required in this build</span>
      <span className={`sk-spirit-num${short ? ' short' : ''}`}>
        {s.state === 'ok' ? s.required : s.state === 'loading' ? '…' : s.state === 'stale' ? 'save to update' : '?'}
      </span>
      {s.state === 'ok' && s.list.length > 0 && (
        <span className="sk-spirit-list">{s.list.map((x) => `${x.name} ${x.cost}`).join(' · ')}</span>
      )}
    </div>
  )
}
