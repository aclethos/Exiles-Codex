// DPS simulator in the build editor. Path of Building's own engine works the numbers out in the
// background (nothing of its interface shows); everything here is the companion's own UI, in
// the game's styling, and every control is a button or list box so the controller reaches it.
// The gear lives in <build>.sim.json beside the .build file. A build pasted from Path of Building
// or PoB Redux can be used instead of this build and its gear.
import { useEffect, useRef, useState } from 'react'
import { unwrap } from '../lib'
import { Empty, Notice } from './Ui'
import type { SimFile, SimResult } from '../../../shared/types'

const fmt = (n: number | undefined, d = 0) => (n === undefined || !Number.isFinite(n) ? '–' : n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }))
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

/** The simulator's state for one build, shared by the gear (inventory) and the results. Calculates only while `live`. */
export function useSim(file: string, hasAscendancy: boolean, live: boolean) {
  const [sim, setSim] = useState<SimFile | null>(null)
  const [res, setRes] = useState<SimResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [classes, setClasses] = useState<string[]>([])
  const runId = useRef(0)
  const liveRef = useRef(live)
  liveRef.current = live
  const ascRef = useRef(hasAscendancy)
  ascRef.current = hasAscendancy

  async function run(s: SimFile | null = sim, mainSkill?: number) {
    if (!s || !liveRef.current) return
    if (!s.pob?.use && !ascRef.current && !s.className) return setRes(null)
    const id = ++runId.current
    setBusy(true)
    setErr(null)
    try {
      const r = unwrap(await window.poe.sim.run(file, mainSkill))
      if (id === runId.current) setRes(r)
    } catch (e) {
      if (id === runId.current) setErr((e as Error).message)
    } finally {
      if (id === runId.current) setBusy(false)
    }
  }

  useEffect(() => {
    let live = true
    setSim(null)
    setRes(null)
    window.poe.sim.read(file).then((r) => {
      if (live) setSim(unwrap(r))
    }).catch((e) => setErr((e as Error).message))
    if (!hasAscendancy) window.poe.sim.classes().then((r) => live && r.ok && setClasses(r.data))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  /** Read the gear again after something else changed the files (Quick gear, Quick skills). */
  async function reload() {
    const r = await window.poe.sim.read(file)
    if (!r.ok) return setErr(r.error)
    setSim(r.data)
    void run(r.data)
  }

  async function save(next: SimFile, recalc = true) {
    setSim(next)
    try {
      const s = unwrap(await window.poe.sim.write(file, next))
      setSim(s)
      if (recalc) void run(s)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  const setItem = (slot: string, text: string) => {
    if (!sim) return
    const items = { ...sim.items }
    if (text.trim()) items[slot] = text
    else delete items[slot]
    return save({ ...sim, items })
  }

  async function pasteItem(slot: string) {
    const t = unwrap(await window.poe.sim.clipboard())
    if (!/^(Item Class|Rarity):/m.test(t)) return setErr('Copy an item first: hover it in game and press Ctrl+C (or your controller\'s copy button), then Paste.')
    await setItem(slot, t.trim())
  }

  async function importPob(text: string): Promise<boolean> {
    try {
      const s = unwrap(await window.poe.sim.importPob(file, text))
      setSim(s)
      void run(s)
      return true
    } catch (e) {
      setErr((e as Error).message)
      return false
    }
  }

  // Calculates once the results are showing and both the gear and the build are read, in whichever
  // order they come; again when the section is reopened or the build's edits are saved.
  useEffect(() => {
    if (live && sim) void run(sim)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, sim === null, hasAscendancy])

  return { file, hasAscendancy, sim, res, busy, err, setErr, classes, run, reload, save, setItem, pasteItem, importPob }
}

export type SimApi = ReturnType<typeof useSim>

export default function DpsSim({ api }: { api: SimApi }) {
  const { file, hasAscendancy, sim, res, busy, err, classes, run, save } = api
  void file
  const [paste, setPaste] = useState('')
  const [pasteOpen, setPasteOpen] = useState(false)
  async function usePasted() {
    if (await api.importPob(paste)) {
      setPaste('')
      setPasteOpen(false)
    }
  }

  if (!sim) return err ? <Notice kind="error">{err}</Notice> : <Empty>Loading…</Empty>
  const usingPob = Boolean(sim.pob?.use)
  const needClass = !usingPob && !hasAscendancy && !sim.className
  const st = res?.stats ?? {}
  const dps = st.CombinedDPS ?? st.TotalDPS ?? 0
  const activeSkills = (res?.skills ?? []).filter((s) => s.active)

  return (
    <div className="sim">
      {/* where the build comes from */}
      <div className="sim-source">
        <button className={`btn small ${!usingPob ? 'primary' : ''}`} title="Work out the numbers now, from this build and its gear" onClick={() => (usingPob ? save({ ...sim, pob: { ...sim.pob!, use: false }, mainSkill: undefined }) : run(sim))}>
          This build and its gear
        </button>
        {sim.pob && (
          <button className={`btn small ${usingPob ? 'primary' : ''}`} onClick={() => save({ ...sim, pob: { ...sim.pob!, use: true }, mainSkill: undefined })} title="The build pasted from Path of Building or PoB Redux">
            Pasted: {sim.pob.name}
          </button>
        )}
        <button className="btn small" onClick={() => setPasteOpen((o) => !o)}>{sim.pob ? 'Paste another…' : 'Use a PoB / PoB Redux build…'}</button>
        {sim.pob && (
          <button className="btn small" onClick={() => save({ ...sim, pob: undefined, mainSkill: undefined })} title="Forget the pasted build">
            Remove pasted
          </button>
        )}
      </div>
      {pasteOpen && (
        <div className="sim-paste" data-pad-closable>
          <div className="muted small">In Path of Building or PoB Redux, open the build and copy its build code (Import/Export → Generate → Copy). Paste it here.</div>
          <textarea
            className="input mono sim-paste-text"
            rows={3}
            value={paste}
            placeholder="Build code or XML"
            onChange={(e) => setPaste(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setPasteOpen(false)}
          />
          <div className="row">
            <button className="btn small" onClick={async () => setPaste(unwrap(await window.poe.sim.clipboard()))}>Paste from clipboard</button>
            <span className="grow" />
            <button className="btn small" onClick={() => setPasteOpen(false)}>Cancel</button>
            <button className="btn small primary" disabled={!paste.trim()} onClick={usePasted}>Use this build</button>
          </div>
        </div>
      )}

      {/* settings (list boxes, so the controller changes them with left and right) */}
      {!usingPob && (
        <div className="sim-settings">
          {!hasAscendancy && (
            <label className="sim-field">
              <span className="stat-label">Class</span>
              <select className="input" value={sim.className ?? ''} onChange={(e) => save({ ...sim, className: e.target.value || undefined })}>
                <option value="">Pick a class</option>
                {classes.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
          <label className="sim-field">
            <span className="stat-label">Character level</span>
            <select className="input" value={sim.level} onChange={(e) => save({ ...sim, level: Number(e.target.value) })}>
              {range(1, 100).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="sim-field">
            <span className="stat-label">Skill gem level</span>
            <select className="input" value={sim.gemLevel} onChange={(e) => save({ ...sim, gemLevel: Number(e.target.value) })}>
              {range(1, 40).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="sim-field">
            <span className="stat-label">Gem quality</span>
            <select className="input" value={sim.gemQuality} onChange={(e) => save({ ...sim, gemQuality: Number(e.target.value) })}>
              {range(0, 30).map((n) => <option key={n} value={n}>{n}%</option>)}
            </select>
          </label>
        </div>
      )}

      {err && <Notice kind="error">{err}</Notice>}
      {needClass && <Notice kind="info">This build has no ascendancy. Pick its class to work out its numbers.</Notice>}

      {/* results */}
      {res && (
        <div className={`sim-results ${busy ? 'busy' : ''}`}>
          <div className="sim-head">
            <div className="sim-dps">
              <span className="sim-dps-num">{fmt(dps)}</span>
              <span className="sim-dps-label">DPS</span>
            </div>
            {(st.TotalDotDPS ?? 0) >= 0.5 && (
              <div className="sim-dps" title="Damage over time: poison, ignite, bleed and the like">
                <span className="sim-dps-num">{fmt(st.TotalDotDPS)}</span>
                <span className="sim-dps-label">DOT DPS</span>
              </div>
            )}
            <label className="sim-field grow">
              <span className="stat-label">Main skill</span>
              <select
                className="input"
                value={res.mainSkill}
                onChange={(e) => {
                  const i = Number(e.target.value)
                  void save({ ...sim, mainSkill: i }, false)
                  void run(sim, i)
                }}
              >
                {activeSkills.map((s) => (
                  <option key={s.index} value={s.index}>
                    {s.label} — {s.problem ? 'no damage' : `${fmt(s.dps)} DPS`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {(res.buffs?.length ?? 0) > 0 && (
            <div className="sim-buffs">
              {res.buffs!.map((b) => (
                <label key={b.name} title={b.charges.length ? `Counts the buff as always up, with your maximum ${b.charges.join(', ')} Charges` : 'Counts the buff as always up'}>
                  <input
                    type="checkbox"
                    checked={sim.buffs?.[b.name] ?? b.on}
                    onChange={(e) => void save({ ...sim, mainSkill: res.mainSkill, buffs: { ...sim.buffs, [b.name]: e.target.checked } })}
                  />
                  Use {b.name}
                  {b.charges.length > 0 && <span className="muted small">max {b.charges.join(' + ')} Charges</span>}
                </label>
              ))}
            </div>
          )}
          {res.problem && <Notice kind="info">Path of Building: {res.problem}{/weapon/i.test(res.problem) ? '. Add a weapon below.' : ''}</Notice>}
          <div className="sim-grid">
            <SimGroup title="Offence" rows={[
              ['Average hit', fmt(st.AverageHit ?? st.AverageDamage)],
              ['Attack / cast rate', fmt(st.Speed, 2)],
              ['Hit chance', st.HitChance !== undefined ? `${fmt(st.HitChance)}%` : '–'],
              ['Crit chance', st.CritChance !== undefined ? `${fmt(st.CritChance, 1)}%` : '–'],
              ['Crit multiplier', st.CritMultiplier !== undefined ? `${fmt(st.CritMultiplier * 100)}%` : '–']
            ]}>
              <DotRows st={st} />
            </SimGroup>
            <SimGroup title="Defence" rows={[
              ['Life', fmt(st.Life)],
              ['Energy Shield', fmt(st.EnergyShield)],
              ['Mana', fmt(st.Mana)],
              ['Spirit', fmt(st.Spirit)],
              ['Armour', fmt(st.Armour)],
              ['Evasion', fmt(st.Evasion)]
            ]}>
              <HitPoolRows st={st} />
            </SimGroup>
            <SimGroup title="Resistances" rows={[
              [<span className="res-fire">Fire</span>, `${fmt(st.FireResist)}%`],
              [<span className="res-cold">Cold</span>, `${fmt(st.ColdResist)}%`],
              [<span className="res-light">Lightning</span>, `${fmt(st.LightningResist)}%`],
              [<span className="res-chaos">Chaos</span>, `${fmt(st.ChaosResist)}%`],
              ['Biggest physical hit', fmt(st.PhysicalMaximumHitTaken)],
              ['Biggest fire hit', fmt(st.FireMaximumHitTaken)],
              ['Biggest chaos hit', fmt(st.ChaosMaximumHitTaken)]
            ]} />
          </div>
          {res.warnings.length > 0 && (
            <ul className="sim-warn">
              {res.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          <div className="muted small sim-foot">
            {res.className}{res.ascendancy ? ` · ${res.ascendancy}` : ''} · level {res.level} · worked out by Path of Building in {(res.ms / 1000).toFixed(1)} s{res.draft ? ' · counting your unsaved passive tree changes' : ''}
          </div>
        </div>
      )}
      {!res && busy && <Empty>Starting Path of Building… (a few seconds the first time)</Empty>}

    </div>
  )
}

/** Damage over time, with an arrow that opens what it's made of. */
function DotRows({ st }: { st: Record<string, number | undefined> }) {
  // every stack together, as the total counts them
  const parts: [string, number][] = [
    ['Poison', st.TotalPoisonDPS ?? st.PoisonDPS ?? 0],
    ['Ignite', st.TotalIgniteDPS ?? st.IgniteDPS ?? 0],
    ['Bleed', st.TotalBleedDPS ?? st.BleedDPS ?? 0]
  ]
  // the skill's own damage over time, burning or caustic ground, decay…
  const other = (st.TotalDotDPS ?? 0) - parts.reduce((n, [, v]) => n + v, 0)
  if (other >= 0.5) parts.push(['Other', other])
  return <DropRows label="Damage over time" value={fmt(st.TotalDotDPS)} what="poison, ignite and bleed" parts={parts.map(([k, v]) => [k, v ? fmt(v) : '–'])} />
}

/** Effective hit pool, with an arrow that opens it for hits of each damage type. */
function HitPoolRows({ st }: { st: Record<string, number | undefined> }) {
  const parts = ([['Physical', ''], ['Fire', 'res-fire'], ['Cold', 'res-cold'], ['Lightning', 'res-light'], ['Chaos', 'res-chaos']] as const)
    .filter(([k]) => st[`${k}EHP`] !== undefined)
    // the engine side sends 0 for no limit
    .map(([k, cls]): [React.ReactNode, string] => [<span className={cls}>{k}</span>, st[`${k}EHP`] ? fmt(st[`${k}EHP`]) : 'Immune'])
  return <DropRows label="Effective hit pool" value={fmt(st.TotalEHP)} what="it for each damage type" parts={parts} />
}

/** A row with an arrow that opens the indented rows under it. */
function DropRows({ label, value, what, parts }: { label: string; value: string; what: string; parts: [React.ReactNode, string][] }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button className={`stat-row sim-dot${open ? ' open' : ''}`} aria-expanded={open} title={`${open ? 'Hide' : 'Show'} ${what}`} onClick={() => setOpen(!open)}>
        <span className="caret" />
        <span className="stat-label">{label}</span>
        <span className="stat-value">{value}</span>
      </button>
      {open &&
        parts.map(([k, v], i) => (
          <div key={i} className="stat-row sim-dot-part">
            <span className="stat-label">{k}</span>
            <span className="stat-value">{v}</span>
          </div>
        ))}
    </>
  )
}

function SimGroup({ title, rows, children }: { title: string; rows: [React.ReactNode, string][]; children?: React.ReactNode }) {
  return (
    <div className="sim-group">
      <div className="sim-sub">{title}</div>
      {rows.map(([k, v], i) => (
        <div key={i} className="stat-row">
          <span className="stat-label">{k}</span>
          <span className="stat-value">{v}</span>
        </div>
      ))}
      {children}
    </div>
  )
}

