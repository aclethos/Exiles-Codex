// Timeless jewels in the tree window: what the one in the build does, and finding the number worth having,
// either by what it does for this build (DPS, EHP) or by the notables the player wants.
import { useEffect, useMemo, useRef, useState } from 'react'
import GameSelect from './GameSelect'
import { findNumbers, gain, TIMELESS, type BestJewel, type Faction, type Found, type Goal, type Power, type Timeless } from '../../../shared/timeless'
import type { JewelInfo, JewelPassive, TreeNodeView } from '../../../shared/types'
import { iconName, jewelArt, type Changed, type Placed } from '../tree/jewels'
import { turnedIcon } from '../tree/art'
import frameOn from '../assets/game/tree/notable-on.png'

/** A changed notable's picture in the game's frame. */
export const NotableIcon = ({ icon, size = 44 }: { icon?: string; size?: number }) => (
  <span className="tl-icon" style={{ width: size, height: size }}>
    <i style={{ inset: size * 0.16, ...turnedIcon(iconName(icon ?? ''), size * 0.68) }} />
    <img src={frameOn} alt="" />
  </span>
)
const art = (by: Faction) => jewelArt(TIMELESS[by].name, 'Timeless Jewel', '')
const Title = ({ by, children }: { by: Faction; children: React.ReactNode }) => (
  <div className="tl-title">
    <img src={art(by)} alt="" />
    {children}
  </div>
)

export function TimelessList({ at, list, onPick, onNumber, onFind }: {
  at: Placed
  list: { n: TreeNodeView; c: Changed }[] // taken notables it changes
  onPick: (h: number) => void
  onNumber: (n: number) => void
  onFind: () => void
}) {
  const t = at.timeless!
  const kind = TIMELESS[t.by]
  const [folded, setFolded] = useState(false)
  const [edit, setEdit] = useState<string | null>(null)
  const n = Number(edit)
  const good = edit !== null && Number.isInteger(n) && n >= kind.min && n <= kind.max
  const save = () => {
    if (!good) return
    if (n !== t.number) onNumber(n)
    setEdit(null)
  }
  return (
    <>
      <button className="tl-head" title={folded ? 'Show the list' : 'Hide the list'} onClick={() => setFolded(!folded)}>
        <Title by={t.by}>{kind.name} {t.number}</Title>
      </button>
      {!folded && (
        <>
          <div className="tl-list">
            <h4>{list.length ? 'Notables you have taken' : 'None of the notables you have taken are in its reach'}</h4>
            {list.map(({ n: node, c }) => (
              <button key={node.h} className="tl-row" title="Not what the game shows? Click to correct it" onClick={() => onPick(node.h)}>
                <NotableIcon icon={at.info.conquered?.notables[c.turned!.id]?.icon} />
                <span>
                  <s>{node.name}{c.turned!.fixed ? ' · corrected' : ''}</s>
                  <b>{c.name}</b>
                  {c.lines.map((l, i) => <em key={i}>{l.text}</em>)}
                </span>
              </button>
            ))}
          </div>
          <div className="tl-foot">
            {edit === null ? (
              <>
                <button className="btn small" onClick={() => setEdit(String(t.number))}>Change number</button>
                <button className="btn small" onClick={onFind}>Find a number</button>
              </>
            ) : (
              <>
                <input className="input tl-num" autoFocus inputMode="numeric" value={edit} title={`${kind.min} to ${kind.max}`} onChange={(e) => setEdit(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={(e) => (e.key === 'Enter' ? save() : e.key === 'Escape' && setEdit(null))} />
                <button className="btn small primary" disabled={!good} title={good ? '' : `${kind.min} to ${kind.max}`} onClick={save}>Save</button>
                <button className="btn small" onClick={() => setEdit(null)}>Cancel</button>
              </>
            )}
          </div>
        </>
      )}
    </>
  )
}

interface Row {
  number: number
  who?: string
  each: Record<string, number>
  hits?: number
  power?: Power
  socket: number
}
const GOALS: [Goal, string][] = [['dps', 'DPS'], ['ehp', 'EHP'], ['both', 'Both']]
const HINT = { dps: 'The most damage', ehp: 'The most effective life: how much damage you can take', both: 'Damage and effective life, a percent of one counting as much as a percent of the other' }
const pct = (a: number, b: number) => (b > 0 ? `${a >= b ? '+' : ''}${((a / b - 1) * 100).toFixed(1)}%` : '–')
const ATTRS: [RegExp, string][] = [[/StrNotable/, 'Strength'], [/DexNotable/, 'Dexterity'], [/IntNotable/, 'Intelligence']]

export function NumberFinder({ file, start, kinds, socket, sockets, around, onSocket, onShow, onUse, onError, onClose }: {
  file: string
  start?: Timeless
  kinds: Partial<Record<Faction, JewelInfo>>
  socket: number
  sockets: { h: number; id: string; open: boolean }[] // that take a timeless jewel: the one asked for, and those the build has
  around: (by: Faction) => { h: number; have: boolean }[]
  onSocket: (h: number) => void
  onShow: (by: Faction, number: number | null) => void
  onUse: (socket: number, by: Faction, number: number, who?: string) => void
  onError: (text: string) => void
  onClose: () => void
}) {
  const [by, setBy] = useState<Faction>(start?.by ?? 'kalguur')
  const [mode, setMode] = useState<'build' | 'pick'>('build')
  const [goal, setGoal] = useState<Goal>('dps')
  const [every, setEvery] = useState(false)
  const [who, setWho] = useState('')
  const [want, setWant] = useState<string[]>([])
  const [taken, setTaken] = useState(true)
  const [rows, setRows] = useState<Row[]>([])
  const [now, setNow] = useState<Power | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [at, setAt] = useState<Row | null>(null)
  const run = useRef(0)
  const kind = TIMELESS[by]
  const notables: Record<string, JewelPassive> = kinds[by]?.conquered?.notables ?? {}
  const here = sockets.find((s) => s.h === socket)

  /** Whatever was being worked out no longer matters. */
  function reset(all = true) {
    run.current++
    setBusy(false)
    setNote('')
    setAt(null)
    onShow(by, null)
    if (all) {
      setRows([])
      setNow(null)
    }
  }
  useEffect(() => () => void run.current++, [])
  useEffect(() => reset(), [by, mode, goal, every, who])

  // the notables picked: worked out here, at once
  const reach = useMemo(() => around(by).filter((n) => !taken || n.have).map((n) => n.h), [by, socket, taken, kinds])
  useEffect(() => {
    if (mode !== 'pick') return
    reset()
    if (!want.length) return
    if (!reach.length) return setNote(taken ? 'None of the notables you have taken are in reach of this socket.' : 'No notables are in reach of this socket.')
    const id = ++run.current
    setBusy(true)
    void findNumbers(by, socket, reach, want, 12, () => id === run.current).then((r: Found[]) => {
      if (id !== run.current) return
      setBusy(false)
      setRows(r.map((f) => ({ number: f.number, each: f.each, hits: f.hits, socket })))
      if (!r.length) setNote('No number gives any of these here.')
    })
  }, [mode, by, want, reach, socket])

  async function best() {
    const list = (every ? sockets : sockets.filter((s) => s.h === socket)).filter((s) => s.open)
    reset()
    if (!list.length) return setNote('Take this socket on the tree first, so the simulator can count the jewel.')
    const id = ++run.current
    setBusy(true)
    const found: Row[] = []
    let reached = 0
    let base: Power | null = null
    for (const [i, s] of list.entries()) {
      setNote(list.length > 1 ? `Working out socket ${i + 1} of ${list.length}…` : 'Working out what each notable does for this build…')
      const r = await window.poe.tree.bestJewels(file, s.id, by, goal, who || undefined)
      if (id !== run.current) return
      if (!r.ok) {
        setBusy(false)
        setNote('')
        return onError(r.error)
      }
      const b = (base = r.data.now)
      reached += r.data.passives
      setNow(b)
      found.push(...r.data.list.map((j: BestJewel): Row => ({ number: j.number, who: j.who, each: j.each, power: j, socket: s.h })))
      found.sort((x, y) => gain(y.power!, b, goal) - gain(x.power!, b, goal))
      setRows(found.slice(0, 12))
    }
    setBusy(false)
    setNote(!reached ? `None of the notables you have taken are in reach of ${list.length > 1 ? 'your sockets' : 'this socket'}.`
      : base && !base.dps && goal !== 'ehp' ? 'The simulator finds no damage in this build, so only EHP can be compared.' : '')
  }

  /** What the picked numbers do for the build. */
  async function compare() {
    if (!here?.open) return setNote('Take this socket on the tree first, so the simulator can count the jewel.')
    const id = ++run.current
    const list = rows
    setBusy(true)
    const ask = async (text: string) => {
      const r = await window.poe.tree.tryJewel(file, here.id, text)
      if (id === run.current && !r.ok) {
        onError(r.error)
        setBusy(false)
        run.current++
      }
      return r.ok && id === run.current ? r.data : null
    }
    const b = await ask('')
    if (!b) return
    setNow(b)
    for (const [i, x] of list.entries()) {
      setNote(`Working out ${i + 1} of ${list.length}…`)
      const p = await ask(kind.text(x.number, who || kind.who[0]))
      if (!p) return
      setRows((old) => old.map((o) => (o.number === x.number ? { ...o, power: p } : o)))
    }
    setBusy(false)
    setNote('')
  }

  function show(r: Row) {
    if (r === at) {
      setAt(null)
      return onShow(by, null)
    }
    if (r.socket !== socket) onSocket(r.socket)
    setAt(r)
  }
  // the socket may have changed first, which takes the shown number away
  useEffect(() => {
    if (at) onShow(by, at.number)
  }, [at, socket])

  const add = ATTRS.map(([re, label]) => ({
    label,
    options: Object.entries(notables).filter(([id, p]) => re.test(p.icon) && !want.includes(id)).map(([id, p]) => ({ value: id, label: p.name, note: p.stats.join(', ') })).sort((a, b) => a.label.localeCompare(b.label))
  })).filter((g) => g.options.length)

  return (
    <>
      <Title by={by}>Find a timeless jewel</Title>
      <button className="close-x tl-close" title="Close" onClick={onClose}>Close</button>
      <div className="tl-list">
        <div className="tl-two">
          {(Object.keys(TIMELESS) as Faction[]).map((k) => (
            <button key={k} className={`btn small ${by === k ? 'active' : ''}`} onClick={() => (setWant([]), setWho(''), setBy(k))}>{TIMELESS[k].name}</button>
          ))}
        </div>
        <div className="tl-two">
          <button className={`btn small ${mode === 'build' ? 'active' : ''}`} onClick={() => setMode('build')}>Best for my build</button>
          <button className={`btn small ${mode === 'pick' ? 'active' : ''}`} onClick={() => setMode('pick')}>By notable</button>
        </div>
        {mode === 'build' ? (
          <>
            <div className="tl-two">
              {GOALS.map(([g, label]) => <button key={g} className={`btn small ${goal === g ? 'active' : ''}`} title={HINT[g]} onClick={() => setGoal(g)}>{label}</button>)}
            </div>
            <label className="tl-check"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} />Try every socket I have</label>
          </>
        ) : (
          <>
            {want.map((id) => (
              <button key={id} className="tl-want" title="Take it off the list" onClick={() => setWant(want.filter((w) => w !== id))}>
                <NotableIcon icon={notables[id]?.icon} size={30} />
                <span>{notables[id]?.name}</span>
                <i />
              </button>
            ))}
            <GameSelect value="" placeholder={kinds[by] ? 'Add a notable you want' : 'Reading the notables…'} disabled={!kinds[by]} groups={add} onChange={(id) => id && setWant([...want, id])} />
            <label className="tl-check"><input type="checkbox" checked={taken} onChange={(e) => setTaken(e.target.checked)} />Only passives I have taken</label>
          </>
        )}
        <GameSelect value={who} placeholder="Any name on the jewel" empty="Any name on the jewel" title="The name decides what keystones in reach become" groups={[{ label: '', options: kind.who.map((w) => ({ value: w, label: w, note: kinds[by] && w === kind.who[0] ? kinds[by]!.conquered?.keystone?.name : undefined })) }]} onChange={setWho} />
        <div className="tl-foot">
          {mode === 'build' ? (
            <button className="btn small primary" disabled={busy} onClick={best}>Find the best</button>
          ) : (
            rows.length > 0 && <button className="btn small" disabled={busy} onClick={compare}>Compare DPS and EHP</button>
          )}
        </div>
        {note && <div className="tl-note">{note}</div>}
        {rows.map((r) => (
          <div key={`${r.socket}:${r.number}:${r.who ?? ''}`} className={`tl-found ${r === at || (at && r.number === at.number && r.socket === at.socket && r.who === at.who) ? 'on' : ''}`}>
            <button className="tl-hit" title="See it on the tree" onClick={() => show(r)}>
              <b>{r.number}</b>
              <span>
                {r.power && now ? <u>{pct(r.power.dps, now.dps)} DPS · {pct(r.power.ehp, now.ehp)} EHP</u> : <u>{r.hits} wanted</u>}
                {r.who && <s>{r.who}</s>}
                <em>{Object.entries(r.each).sort((a, b) => b[1] - a[1]).map(([id, n]) => (n > 1 ? `${n}× ` : '') + (notables[id]?.name ?? id)).join(', ')}</em>
              </span>
            </button>
            <span className="tl-do">
              <button className="btn tiny" title="Search the trade site for this number" onClick={async () => { const x = await window.poe.tree.tradeTimeless(by, r.number, r.who ?? (who || undefined)); if (!x.ok) onError(x.error) }}>Trade</button>
              {at && r.number === at.number && r.socket === at.socket && <button className="btn tiny" title="Put this jewel in the socket and in this build's gear" onClick={() => onUse(r.socket, by, r.number, r.who ?? (who || undefined))}>Use</button>}
            </span>
          </div>
        ))}
        {rows.length > 0 && !busy && <div className="tl-note">Click a number to see it on the tree.{mode === 'build' ? ' Gains are over your build as it is now.' : ''}</div>}
      </div>
    </>
  )
}
