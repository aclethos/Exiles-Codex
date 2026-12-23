// Full filter editor (its own window): sections on the left, the section's rules in the middle,
// and a loot preview on the right that shows how each sample item would look in game.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { isKey, useKeys } from '../binds'
import WinControls from '../components/WinControls'
import EditorMenu from '../components/EditorMenu'
import { matchItem, newBlock, parseFilter, parseItemText, serializeFilter, type FBlock, type FilterDoc, type LootItem } from '../../../shared/filterModel'
import type { ItemBase } from '../../../shared/types'
import RuleCard, { problemsOf } from '../filter/RuleCard'
import { ItemLabel } from '../filter/Label'
import { fromBase, labelText, randomLoot, showcase } from '../filter/loot'
import { PlayButton, SoundsCtx } from '../filter/sound'

const GROUNDS = ['Woods', 'Desert', 'Caves', 'Jungle'] as const
type Sel = { section: string; sub?: string }

export default function FilterEditor() {
  const keys = useKeys()
  const q = new URLSearchParams(location.search)
  const [file, setFile] = useState(q.get('file') ?? '')
  const [online, setOnline] = useState(q.get('online') === '1')
  const [name, setName] = useState(file)
  const [doc, setDoc] = useState<FilterDoc | null>(null)
  const [history, setHistory] = useState<FilterDoc[]>([])
  const [changes, setChanges] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [sel, setSel] = useState<Sel | null>(null)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [textMode, setTextMode] = useState<string | null>(null)
  const [saveAs, setSaveAs] = useState<string | null>(null)
  const [bases, setBases] = useState<ItemBase[]>([])
  const [sounds, setSounds] = useState<string[]>([])
  const [area, setArea] = useState(() => Number(localStorage.getItem('filter.area') ?? 75))
  const [loot, setLoot] = useState<LootItem[]>([])
  const [picked, setPicked] = useState<number | null>(null)
  const [showHidden, setShowHidden] = useState(true)
  const [ground, setGround] = useState<(typeof GROUNDS)[number]>('Woods')
  const middle = useRef<HTMLDivElement>(null)

  async function load(f: string, isOnline: boolean) {
    const r = isOnline ? await window.poe.filters.readOnline(f) : await window.poe.filters.read(f)
    if (!r.ok) return setErr(r.error)
    const d = parseFilter(r.data.text)
    setDoc(d)
    setHistory([])
    setChanges(0)
    setName(isOnline && 'name' in r.data ? r.data.name : f)
    document.title = `Filter Editor — ${isOnline && 'name' in r.data ? r.data.name : f}`
    setSel((s) => s ?? (d.blocks[0] ? { section: d.blocks[0].section } : null))
  }

  useEffect(() => {
    load(file, online)
    window.poe.filters.bases().then((r) => (r.ok ? setBases(r.data) : setErr(r.error)))
    window.poe.filters.sounds().then((r) => r.ok && setSounds(r.data))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (bases.length && !loot.length) setLoot(showcase(bases, area))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bases])
  useEffect(() => localStorage.setItem('filter.area', String(area)), [area])

  const update = (fn: (d: FilterDoc) => FilterDoc) => {
    if (!doc || online) return
    setHistory((h) => [...h.slice(-99), doc])
    setDoc(fn(doc))
    setChanges((c) => c + 1)
  }
  const undo = () => {
    if (!history.length) return
    setDoc(history[history.length - 1])
    setHistory((h) => h.slice(0, -1))
    setChanges((c) => Math.max(0, c - 1))
  }
  const setBlock = (nb: FBlock) => update((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === nb.id ? nb : b)) }))

  // Ctrl+Z undo; Ctrl+V of an item copied in game adds it to the loot preview.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select')
      if (isKey(e, 'undo') && !typing) {
        e.preventDefault()
        undo()
      }
    }
    const paste = (e: ClipboardEvent) => {
      const t = e.clipboardData?.getData('text') ?? ''
      if (!/^Item Class:/m.test(t)) return
      const it = parseItemText(t, bases.map((b) => b.name))
      if (!it) return
      e.preventDefault()
      const b = bases.find((x) => x.name === it.base)
      const full = b ? { ...fromBase(b), ...it, w: b.w, h: b.h, dropLevel: b.drop } : it
      setLoot((l) => [full, ...l])
      setPicked(0)
      setMsg(`Added ${it.name ?? it.base} from the clipboard`)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('paste', paste)
    }
  })

  // ---- sections
  const sections = useMemo(() => {
    const out: { section: string; subs: string[]; count: number; hidden: number }[] = []
    for (const b of doc?.blocks ?? []) {
      let s = out.find((x) => x.section === b.section)
      if (!s) out.push((s = { section: b.section, subs: [], count: 0, hidden: 0 }))
      s.count++
      if (b.vis === 'Hide') s.hidden++
      if (b.sub && !s.subs.includes(b.sub)) s.subs.push(b.sub)
    }
    return out
  }, [doc])

  // Sections sorted into a few collapsible groups (Currency, Endgame, Leveling…), in filter order.
  const groups = useMemo(() => {
    const out: { name: string; sections: typeof sections }[] = []
    for (const s of sections) {
      const name = groupOf(s.section)
      let g = out.find((x) => x.name === name)
      if (!g) out.push((g = { name, sections: [] }))
      g.sections.push(s)
    }
    return out.sort((a, b) => GROUPS.indexOf(a.name) - GROUPS.indexOf(b.name))
  }, [sections])
  const [openGroups, setOpenGroupsRaw] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem('filter.openGroups') ?? '[]') as string[]))
  const setOpenGroups = (s: Set<string>) => {
    setOpenGroupsRaw(s)
    localStorage.setItem('filter.openGroups', JSON.stringify([...s]))
  }
  const toggleGroup = (name: string) => {
    const n = new Set(openGroups)
    if (n.has(name)) n.delete(name)
    else n.add(name)
    setOpenGroups(n)
  }

  // ---- loot preview
  const results = useMemo(() => (doc ? loot.map((it) => matchItem(doc, it, area)) : []), [doc, loot, area])
  const pickedRes = picked != null ? results[picked] : undefined
  const pickedIds = new Set(pickedRes?.blocks ?? [])
  const finalId = pickedRes?.blocks[pickedRes.blocks.length - 1]

  const shown = useMemo(() => {
    if (!doc) return []
    const s = search.trim().toLowerCase()
    if (s)
      return doc.blocks.filter(
        (b) => b.comment.toLowerCase().includes(s) || b.section.toLowerCase().includes(s) || b.conds.some((c) => c.values.some((v) => v.toLowerCase().includes(s)))
      )
    if (!sel) return doc.blocks
    return doc.blocks.filter((b) => b.section === sel.section && (!sel.sub || b.sub === sel.sub))
  }, [doc, sel, search])

  const problems = useMemo(() => (doc?.blocks ?? []).filter((b) => !b.disabled && problemsOf(b).length), [doc])

  function goTo(id: number) {
    const b = doc?.blocks.find((x) => x.id === id)
    if (!b) return
    setSearch('')
    setSel({ section: b.section, sub: b.sub })
    setOpen((o) => new Set(o).add(id))
    setTimeout(() => document.getElementById(`rule-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50)
  }

  // ---- rule list operations
  function move(id: number, dir: -1 | 1) {
    update((d) => {
      const i = d.blocks.findIndex((b) => b.id === id)
      const j = i + dir
      if (j < 0 || j >= d.blocks.length) return d
      const blocks = [...d.blocks]
      const [a, c] = [blocks[i], blocks[j]]
      // Swap the rules but leave the comment lines above them where they are.
      blocks[i] = { ...c, lead: a.lead }
      blocks[j] = { ...a, lead: c.lead }
      return { ...d, blocks }
    })
  }
  function remove(id: number) {
    update((d) => {
      const i = d.blocks.findIndex((b) => b.id === id)
      const blocks = [...d.blocks]
      const [gone] = blocks.splice(i, 1)
      // Keep section headers: hand the removed rule's comment lines to the next rule.
      if (blocks[i]) blocks[i] = { ...blocks[i], lead: [...gone.lead, ...blocks[i].lead] }
      return { ...d, blocks, tail: blocks[i] ? d.tail : [...gone.lead, ...d.tail] }
    })
  }
  function duplicate(id: number) {
    update((d) => {
      const i = d.blocks.findIndex((b) => b.id === id)
      const copy = { ...d.blocks[i], id: d.nextId, lead: [] }
      const blocks = [...d.blocks]
      blocks.splice(i + 1, 0, copy)
      return { ...d, blocks, nextId: d.nextId + 1 }
    })
  }
  function addRule() {
    if (!sel || !doc) return
    const d2 = { ...doc }
    const nb = newBlock(d2, sel.section, sel.sub)
    update((d) => {
      let at = -1
      d.blocks.forEach((b, i) => b.section === sel.section && (!sel.sub || b.sub === sel.sub) && (at = i))
      const blocks = [...d.blocks]
      blocks.splice(at + 1, 0, nb)
      return { ...d, blocks, nextId: d2.nextId }
    })
    setOpen((o) => new Set(o).add(nb.id))
    setTimeout(() => document.getElementById(`rule-${nb.id}`)?.scrollIntoView({ block: 'center' }), 50)
  }
  function dropBase(toId: number, fromId: number, value: string) {
    update((d) => ({
      ...d,
      blocks: d.blocks.map((b) => {
        if (b.id === fromId)
          return { ...b, dirty: true, conds: b.conds.map((c) => (c.key === 'BaseType' ? { ...c, values: c.values.filter((v) => v !== value), raw: '' } : c)).map(fix) }
        if (b.id === toId) {
          const has = b.conds.some((c) => c.key === 'BaseType')
          const conds = has
            ? b.conds.map((c) => (c.key === 'BaseType' && !c.values.includes(value) ? { ...c, values: [...c.values, value], raw: '' } : c)).map(fix)
            : [...b.conds, fix({ key: 'BaseType', op: '==', values: [value], raw: '' })]
          return { ...b, dirty: true, conds }
        }
        return b
      })
    }))
    setMsg(`Moved "${value}"`)
  }

  // ---- saving
  async function save() {
    if (!doc || online) return
    if (problems.length) return setErr(`Fix ${problems.length} rule${problems.length > 1 ? 's' : ''} first (marked ⚠)`)
    const text = serializeFilter(doc)
    const r = await window.poe.filters.write(file, text)
    if (!r.ok) return setErr(r.error)
    setDoc(parseFilter(text))
    setHistory([])
    setChanges(0)
    setErr(null)
    setMsg('Saved (the old version was backed up). Re-select the filter in game under Options > Game to load it.')
  }
  async function saveCopy(n: string) {
    if (!doc) return
    const fname = n.trim().replace(/\.filter$/i, '') + '.filter'
    const r = await window.poe.filters.create(fname, serializeFilter(doc))
    if (!r.ok) return setErr(r.error)
    setFile(fname)
    setOnline(false)
    setSaveAs(null)
    await load(fname, false)
    setMsg(`Saved as ${fname}. You can edit this copy freely.`)
  }

  const bare = (body: ReactNode) => (
    <div className="fe-app win">
      <header className="fe-bar">
        <span className="fe-title">Filter Editor</span>
        <span className="grow" />
        <WinControls />
      </header>
      {body}
    </div>
  )
  if (err && !doc) return bare(<div className="notice notice-error">{err}</div>)
  if (!doc) return bare(<div className="empty">Loading filter…</div>)

  return (
    <SoundsCtx.Provider value={sounds}>
    <div className="fe-app win">
      <datalist id="fb-bases">{bases.map((b) => <option key={b.name} value={b.name} />)}</datalist>
      <datalist id="fb-classes">{[...new Set(bases.map((b) => b.cls))].sort().map((c) => <option key={c} value={c} />)}</datalist>

      <header className="fe-bar">
        <span className="fe-title">{name}</span>
        {online && <span className="rule-tag">followed online: read-only</span>}
        <span className="muted small">{doc.blocks.length} rules</span>
        {changes > 0 && <span className="gold small">{changes} unsaved change{changes > 1 ? 's' : ''}</span>}
        <span className="grow" />
        {msg && <span className="fe-msg good small" onClick={() => setMsg(null)}>{msg}</span>}
        {err && <span className="fe-msg bad small" onClick={() => setErr(null)}>{err}</span>}
        <button className="btn small" data-pad-action="undo" disabled={!history.length} onClick={undo} title={keys.undo}>Undo</button>
        <button className="btn small" data-pad-action="revert" disabled={!changes} onClick={() => load(file, online)}>Revert</button>
        <button className="btn small" onClick={() => setTextMode(textMode == null ? serializeFilter(doc) : null)}>{textMode == null ? 'Text view' : 'Rule view'}</button>
        {saveAs == null ? (
          <button className="btn small" onClick={() => setSaveAs((online ? name : file.replace(/\.filter$/i, '')) + ' (custom)')}>Save as copy…</button>
        ) : (
          <form className="row" onSubmit={(e) => (e.preventDefault(), saveCopy(saveAs))}>
            <input className="input" autoFocus value={saveAs} onChange={(e) => setSaveAs(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setSaveAs(null)} />
            <button className="btn small primary" disabled={!saveAs.trim()}>Save copy</button>
            <button type="button" className="btn small" onClick={() => setSaveAs(null)}>Cancel</button>
          </form>
        )}
        {!online && <button className="btn small primary" data-pad-action="save" disabled={!changes} onClick={save}>Save</button>}
        <WinControls />
        <EditorMenu title="Filter Editor" />
      </header>

      {textMode != null ? (
        <div className="fe-text">
          <textarea className="input mono code" value={textMode} readOnly={online} spellCheck={false} onChange={(e) => setTextMode(e.target.value)} />
          {!online && (
            <div className="row">
              <button
                className="btn small primary"
                onClick={() => {
                  update(() => parseFilter(textMode))
                  setTextMode(null)
                  setMsg('Text applied; press Save to write it')
                }}
              >
                Apply text
              </button>
              <span className="muted small">Edits the whole file directly. Apply, then Save.</span>
            </div>
          )}
        </div>
      ) : (
        <div className="fe-cols">
          <aside className="fe-sections" data-pad-tabs=".sec">
            <input className="input" placeholder="Search rules, e.g. Divine Orb" value={search} onChange={(e) => setSearch(e.target.value)} />
            {groups.length > 1 && (
              <div className="sec-tools">
                <button className="link-btn" onClick={() => setOpenGroups(new Set(groups.map((g) => g.name)))}>Open all</button>
                <button className="link-btn" onClick={() => setOpenGroups(new Set())}>Close all</button>
              </div>
            )}
            {groups.map((g) => {
              // The group holding the selected section always stays open.
              const isOpen = groups.length === 1 || openGroups.has(g.name) || g.sections.some((s) => s.section === sel?.section)
              const ghit = pickedRes && g.sections.some((s) => doc.blocks.some((b) => b.section === s.section && pickedIds.has(b.id)))
              return (
                <div key={g.name} className="sec-group">
                  {groups.length > 1 && (
                    <button className={`sec-head ${isOpen ? 'open' : ''} ${ghit ? 'hit' : ''}`} onClick={() => toggleGroup(g.name)}>
                      <span className="caret">{isOpen ? '▾' : '▸'}</span>
                      <span className="grow">{g.name}</span>
                      <span className="muted small">{g.sections.reduce((n, s) => n + s.count, 0)}</span>
                    </button>
                  )}
                  {isOpen && (
                    <ul>
                      {g.sections.map((s) => {
                        const hit = pickedRes && doc.blocks.some((b) => b.section === s.section && pickedIds.has(b.id))
                        return (
                          <li key={s.section}>
                            <button
                              className={`sec ${sel?.section === s.section && !sel.sub && !search ? 'on' : ''} ${hit ? 'hit' : ''}`}
                              title={s.section}
                              onClick={() => (setSearch(''), setSel({ section: s.section }))}
                            >
                              <span className="sec-name">{shortName(s.section, g.name)}</span>
                              <span className="muted small">{s.count}</span>
                            </button>
                            {sel?.section === s.section &&
                              s.subs.map((sub) => (
                                <button key={sub} className={`sec sub ${sel.sub === sub ? 'on' : ''}`} title={sub} onClick={() => setSel({ section: s.section, sub })}>
                                  <span className="sec-name">{sub}</span>
                                </button>
                              ))}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )
            })}
          </aside>

          <main className="fe-rules" ref={middle}>
            <div className="fe-rules-head">
              <h3>{search ? `Rules matching "${search}"` : sel?.sub ?? sel?.section ?? 'All rules'}</h3>
              <span className="muted small">
                {shown.length} rule{shown.length === 1 ? '' : 's'} · rules are checked top to bottom; the first match decides
              </span>
              <span className="grow" />
              {!online && !search && sel && <button className="btn small" onClick={addRule}>+ Add rule</button>}
            </div>
            {problems.length > 0 && (
              <div className="notice notice-error">
                {problems.length} rule{problems.length > 1 ? 's need' : ' needs'} fixing before saving:{' '}
                {problems.slice(0, 5).map((b) => (
                  <button key={b.id} className="link-btn" onClick={() => goTo(b.id)}>
                    {b.section} ({problemsOf(b)[0]})
                  </button>
                ))}
              </div>
            )}
            {shown.map((b) => {
              const i = doc.blocks.indexOf(b)
              const same = (j: number) => doc.blocks[j] && doc.blocks[j].section === b.section && doc.blocks[j].sub === b.sub
              return (
                <RuleCard
                  key={b.id}
                  b={b}
                  open={open.has(b.id)}
                  readOnly={online}
                  matched={b.id === finalId ? 'final' : pickedIds.has(b.id) ? 'continue' : undefined}
                  canUp={same(i - 1)}
                  canDown={same(i + 1)}
                  onToggle={() => setOpen((o) => { const n = new Set(o); if (n.has(b.id)) n.delete(b.id); else n.add(b.id); return n })}
                  onChange={setBlock}
                  onMove={(d) => move(b.id, d)}
                  onDuplicate={() => duplicate(b.id)}
                  onDelete={() => remove(b.id)}
                  onDropBase={(from, v) => dropBase(b.id, from, v)}
                />
              )
            })}
          </main>

          <aside className="fe-preview">
            <div className="row wrap">
              <label className="small">
                Area level{' '}
                <input className="input num" type="number" min={1} max={100} value={area} onChange={(e) => setArea(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
              </label>
              <button className="btn tiny" onClick={() => (setLoot(showcase(bases, area)), setPicked(null))}>Showcase</button>
              <button className="btn tiny" onClick={() => (setLoot(randomLoot(bases, area)), setPicked(null))}>Random loot</button>
              <button className="btn tiny" onClick={() => (setLoot([]), setPicked(null))}>Clear</button>
            </div>
            <div className="row wrap">
              <label className="check small">
                <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show hidden items (faded)
              </label>
              <select className="input small" value={ground} onChange={(e) => setGround(e.target.value as typeof ground)}>
                {GROUNDS.map((g) => <option key={g}>{g}</option>)}
              </select>
            </div>
            <div className={`ground g-${ground}`}>
              {loot.map((it, i) => {
                const r = results[i]
                if (!r) return null
                const hidden = r.style.vis === 'Hide'
                if (hidden && !showHidden) return null
                return (
                  <ItemLabel
                    key={i}
                    style={r.style}
                    text={labelText(it)}
                    hidden={hidden}
                    selected={picked === i}
                    onClick={() => setPicked(picked === i ? null : i)}
                    title={`${it.rarity} ${it.cls} · item level ${it.ilvl}${r.style.sound ? ' · ' + r.style.sound : ''} — click for details`}
                  />
                )
              })}
              {!loot.length && <div className="muted small">No loot. Press Showcase or Random loot, or copy an item in game (Ctrl+C) and press Ctrl+V here.</div>}
            </div>
            <div className="muted small">
              {results.filter((r) => r.style.vis === 'Hide').length} of {loot.length} items hidden · copy an item in game (Ctrl+C) and press Ctrl+V here to test it
            </div>

            {picked != null && loot[picked] && pickedRes && (
              <div className="item-detail">
                <div className="item-name">{loot[picked].name ?? loot[picked].base}</div>
                <div className="muted small">
                  {loot[picked].rarity} · {loot[picked].cls} · item level {loot[picked].ilvl}
                  {loot[picked].stack ? ` · stack ${loot[picked].stack}` : ''}
                  {loot[picked].waystoneTier ? ` · tier ${loot[picked].waystoneTier}` : ''}
                  {loot[picked].quality ? ` · quality ${loot[picked].quality}` : ''}
                  {loot[picked].identified === false ? ' · unidentified' : ''}
                </div>
                {pickedRes.blocks.length ? (
                  <>
                    <div className="small">
                      {pickedRes.style.vis === 'Hide' ? 'Hidden' : pickedRes.style.vis === 'Minimal' ? 'Shown small' : 'Shown'} by:
                    </div>
                    {pickedRes.blocks.map((id) => {
                      const b = doc.blocks.find((x) => x.id === id)!
                      return (
                        <button key={id} className="link-btn block" onClick={() => goTo(id)}>
                          {id === finalId ? '→' : '+'} {b.section}
                          {b.sub ? ` › ${b.sub}` : ''} {b.tier ? `(${b.tier})` : ''}
                        </button>
                      )
                    })}
                  </>
                ) : (
                  <div className="small">No rule matches: the game shows it with its default label.</div>
                )}
                {pickedRes.style.sound && (
                  <div className="row small">
                    Sound: {pickedRes.style.sound}
                    <PlayButton
                      vol={pickedRes.style.soundVol ?? 200}
                      file={/^Sound \d+$/.test(pickedRes.style.sound) ? undefined : pickedRes.style.sound}
                      builtIn={Number(pickedRes.style.sound.match(/^Sound (\d+)$/)?.[1] ?? 0) || undefined}
                    />
                  </div>
                )}
                {pickedRes.unknown.length > 0 && <div className="muted small">Not checked in the preview: {pickedRes.unknown.join(', ')}</div>}
                <button className="btn tiny" onClick={() => (setLoot((l) => l.filter((_, j) => j !== picked)), setPicked(null))}>Remove from preview</button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
    </SoundsCtx.Provider>
  )
}

// Section groups, checked in order: the first that fits a section's title wins.
const GROUPS = ['Currency', 'Uniques', 'Gear & Crafting', 'Gems & Socketables', 'Endgame', 'Leveling', 'Other']
const GROUP_RULES: [string, RegExp][] = [
  ['Leveling', /level(l)?ing|campaign|\bact\s?\d/i],
  ['Uniques', /unique/i],
  ['Endgame', /endgame|waystone|map|tablet|fragment|relic|logbook|expedition|breach|ritual|delirium|pinnacle|\bkeys?\b|trial|sekhema/i],
  ['Currency', /currenc|gold|essence|omen|catalyst|shard|stack/i],
  ['Gems & Socketables', /\bgems?\b|socketable|rune|soul core|uncut/i],
  ['Gear & Crafting', /gear|rare|magic|normal|craft|bases?\b|exotic|exceptional|flask|charm|jewel|identified|\bmods?\b|decorator|hide layer|untiered|salvag|armou?r|weapon|item/i]
]
function groupOf(section: string): string {
  return GROUP_RULES.find(([, re]) => re.test(section))?.[0] ?? 'Other'
}
/** "Leveling - Life Mana Flasks" shown inside the Leveling group reads as "Life Mana Flasks". */
function shortName(section: string, group: string): string {
  const word = group.split(/[\s&]/)[0]
  const m = section.match(new RegExp(`^${word}\\w*\\s*[-:–]\\s*(.+)$`, 'i'))
  return m ? m[1] : section
}

/** Rebuild a condition's line text after its values changed. */
function fix<T extends { key: string; op: string; values: string[]; count?: number; raw: string }>(c: T): T {
  if (c.raw) return c
  const vals = c.values.map((v) => `"${v}"`)
  return { ...c, raw: '\t' + [c.key, c.op ? c.op + (c.count ?? '') : '', ...vals].filter(Boolean).join(' ') }
}
