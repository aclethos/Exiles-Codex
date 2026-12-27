// Full filter editor (its own window). The Everything tab is a pile of loot as the filter shows it:
// click an item to change its look. The other tabs lay the filter's own sections out as tiers of
// items, or as a list of rules where tiers don't fit (gear, levelling).
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { isKey, useKeys } from '../binds'
import WinControls from '../components/WinControls'
import EditorMenu from '../components/EditorMenu'
import { blockLabel, blockStyle, makeLine, matchItem, newBlock, parseFilter, parseItemText, serializeFilter, withoutMinimal, type FBlock, type FilterDoc, type LootItem } from '../../../shared/filterModel'
import type { ItemBase } from '../../../shared/types'
import { TABS, addTier, isShared, moveToTier, partsOf, splitOff, type Part, type Tab, type Tier } from '../../../shared/filterTiers'
import GameSelect from '../components/GameSelect'
import NameInput, { NamesCtx } from '../filter/NameInput'
import RuleRow, { problemsOf, type CardProps } from '../filter/RuleCard'
import StylePanel, { lookOf, resetLook, usePalette, type Change } from '../filter/StylePanel'
import TierBoard from '../filter/TierBoard'
import { ItemLabel } from '../filter/Label'
import { dropOf, fromBase, labelText, randomLoot, showcase } from '../filter/loot'
import { SoundsCtx } from '../filter/sound'

const GROUNDS = ['Woods', 'Desert', 'Caves', 'Jungle'] as const
const EVERYTHING = 'Everything'
const TAB_NAMES: Partial<Record<Tab, string>> = { Gems: 'Gems & Runes', Other: 'Other rules' }
/** What the category tabs have picked: a rule or tier, and one item in it. */
type Sel = { id: number; base?: string }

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
  const [conds, setConds] = useState(false) // the picked rule's conditions are showing
  const [tab, setTab] = useState<Tab | typeof EVERYTHING>(EVERYTHING)
  const [partOf, setPartOf] = useState<Partial<Record<Tab, string>>>({}) // the section open on each tab
  const [find, setFind] = useState('')
  const [only, setOnly] = useState(false) // change just the picked item, not everything its rule covers
  const [asRead, setAsRead] = useState<Map<number, FBlock>>(new Map()) // rules as the file has them
  const lastChange = useRef({ key: '', at: 0 })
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
    setAsRead(new Map(d.blocks.map((b) => [b.id, b])))
    setHistory([])
    // a file with rules the game refuses: they are already put right here, and only need saving
    const fixed = isOnline || withoutMinimal(r.data.text) === r.data.text ? 0 : 1
    setChanges(fixed)
    if (fixed) setMsg('This filter had "Minimal" rules, which the game refuses to load. They are now small Show rules; press Save to repair the file.')
    setSel(null)
    setName(isOnline && 'name' in r.data ? r.data.name : f)
    document.title = `Filter Editor — ${isOnline && 'name' in r.data ? r.data.name : f}`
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

  /** Changes with the same key in quick succession (a drag along a slider) undo together. */
  const update = (fn: (d: FilterDoc) => FilterDoc, key = '') => {
    if (!doc || online) return
    const now = Date.now()
    const more = key !== '' && history.length > 0 && lastChange.current.key === key && now - lastChange.current.at < 800
    lastChange.current = { key, at: now }
    if (!more) {
      setHistory((h) => [...h.slice(-99), doc])
      setChanges((c) => c + 1)
    }
    setDoc(fn(doc))
  }
  const undo = () => {
    if (!history.length) return
    lastChange.current = { key: '', at: 0 }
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

  // ---- tabs: the filter's sections, as tiers or as rules
  const parts = useMemo(() => (doc ? partsOf(doc) : []), [doc])
  const tabs = TABS.filter((t) => parts.some((p) => p.tab === t))
  const tabParts = parts.filter((p) => p.tab === tab)
  // a tab opens on its first section with tiers, which is what most people come for
  const part: Part | undefined = tabParts.find((p) => p.key === partOf[tab as Tab]) ?? tabParts.find((p) => p.rows.some((r) => r.tiers)) ?? tabParts[0]
  const palette = usePalette(doc?.blocks ?? [])

  // ---- loot preview
  const results = useMemo(() => (doc ? loot.map((it) => matchItem(doc, it, area)) : []), [doc, loot, area])
  const pickedRes = picked != null ? results[picked] : undefined
  const finalId = pickedRes?.blocks[pickedRes.blocks.length - 1]

  const found = useMemo(() => {
    const s = search.trim().toLowerCase()
    if (!doc || !s) return []
    return doc.blocks.filter((b) => b.comment.toLowerCase().includes(s) || b.section.toLowerCase().includes(s) || b.conds.some((c) => c.values.some((v) => v.toLowerCase().includes(s))))
  }, [doc, search])

  const problems = useMemo(() => (doc?.blocks ?? []).filter((b) => !b.disabled && problemsOf(b).length), [doc])

  function goTo(id: number) {
    const b = doc?.blocks.find((x) => x.id === id)
    if (!b) return
    const p = parts.find((x) => x.rows.some((r) => (r.rule ? r.rule.id === id : r.tiers.some((t) => t.b.id === id))))
    if (!p) return
    setSearch('')
    setTab(p.tab)
    setPartOf((o) => ({ ...o, [p.tab]: p.key }))
    setSel({ id })
    setConds(false)
    setTimeout(() => document.getElementById(`rule-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80)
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
    if (!part || !doc) return
    const d2 = { ...doc }
    const nb = newBlock(d2, part.section, part.sub || undefined)
    update((d) => {
      let at = -1
      d.blocks.forEach((b, i) => b.section === part.section && (part.sub == null || (b.sub ?? '') === part.sub) && (at = i))
      const blocks = [...d.blocks]
      blocks.splice(at + 1, 0, nb)
      return { ...d, blocks, nextId: d2.nextId }
    })
    setSel({ id: nb.id })
    setConds(true)
    setTimeout(() => document.getElementById(`rule-${nb.id}`)?.scrollIntoView({ block: 'center' }), 50)
  }
  function dropBase(toId: number, fromId: number, value: string) {
    update((d) => ({
      ...d,
      blocks: d.blocks.map((b) => {
        if (b.id === fromId) return without(b, value)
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

  /** A rule of its own for an item nothing in the filter covers. */
  function styleNew(name: string) {
    if (!doc) return
    const last = doc.blocks[doc.blocks.length - 1]
    const d2 = { ...doc }
    const nb = { ...newBlock(d2, last?.section ?? 'Rules', last?.sub), comment: name, conds: [makeLine('BaseType', '==', [name])] }
    update((d) => ({ ...d, blocks: [...d.blocks, nb], nextId: d2.nextId }))
  }

  /** Drops an item (dragged, or typed in) on a tier. From another tier of the set it moves; else it's added. */
  function toTier(set: Tier[], to: Tier, from: number, value: string) {
    if (from === to.b.id) return
    const base = bases.find((b) => b.name.toLowerCase() === value.toLowerCase())?.name ?? value
    const ids = set.map((t) => t.b.id)
    update((d) => {
      const outside = from >= 0 && !ids.includes(from)
      const d1 = outside ? { ...d, blocks: d.blocks.map((b) => (b.id === from ? without(b, value) : b)) } : d
      return moveToTier(d1, ids, base, to.b.id)
    })
    setSel({ id: to.b.id, base })
    setMsg(`${base}: now in ${to.name}`)
  }

  // ---- saving
  async function save() {
    if (!doc || online) return
    if (problems.length) return setErr(`Fix ${problems.length} rule${problems.length > 1 ? 's' : ''} first (marked ⚠)`)
    const text = serializeFilter(doc)
    const r = await window.poe.filters.write(file, text)
    if (!r.ok) return setErr(r.error)
    const saved = parseFilter(text)
    saved.blocks.forEach((b, i) => (b.wasSize = doc.blocks[i]?.wasSize))
    // rules are numbered afresh, in the same order: keep the same one picked
    const at = doc.blocks.findIndex((b) => b.id === sel?.id)
    setSel(sel && saved.blocks[at] ? { ...sel, id: saved.blocks[at].id } : null)
    setDoc(saved)
    setAsRead(new Map(saved.blocks.map((b) => [b.id, b])))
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

  const names = useMemo(() => ({ bases: bases.map((b) => b.name), classes: [...new Set(bases.map((b) => b.cls))].sort() }), [bases])
  const bare = (body: ReactNode) => (
    <div className="fx book">
      <div className="fx-cover" />
      <nav className="fx-tabs" />
      <main className="fx-main">{body}</main>
      <aside className="fx-side" />
      <WinControls />
    </div>
  )
  if (err && !doc) return bare(<div className="notice notice-error">{err}</div>)
  if (!doc) return bare(<div className="empty">Loading filter…</div>)

  // ---- what the side panel is about
  const scene = tab === EVERYTHING
  const item = scene && picked != null ? loot[picked] : undefined
  const id = scene ? finalId : sel?.id
  const block = id != null ? doc.blocks.find((b) => b.id === id) : undefined
  const base = scene ? item?.base : sel?.base
  const shared = Boolean(block && base && isShared(block, base))
  const change: Change = (fn, key) => {
    if (!block) return
    if (shared && only && base) {
      const nid = doc.nextId // the id its own rule gets
      if (!scene) setSel({ id: nid, base })
      update((d) => {
        const s = splitOff(d, block.id, base)
        return { ...s.doc, blocks: s.doc.blocks.map((b) => (b.id === nid ? fn(b) : b)) }
      }, `${nid} ${key}`)
    } else update((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === block.id ? fn(b) : b)) }), `${block.id} ${key}`)
  }
  const was = block && asRead.get(block.id)
  const set = part && !scene ? part.rows.find((x) => x.tiers?.some((t) => t.b.id === block?.id))?.tiers : undefined
  const tier = set?.find((t) => t.b.id === block?.id)
  const others = block ? block.conds.filter((c) => c.key === 'BaseType' && c.op === '==').flatMap((c) => c.values).filter((v) => v !== base) : []

  const card = (b: FBlock): CardProps => {
    const i = doc.blocks.indexOf(b)
    const near = (j: number) => Boolean(doc.blocks[j] && doc.blocks[j].section === b.section && doc.blocks[j].sub === b.sub)
    return {
      b,
      open: conds && sel?.id === b.id,
      readOnly: online,
      canUp: near(i - 1),
      canDown: near(i + 1),
      onToggle: () => {
        setSel(sel?.id === b.id ? null : { id: b.id })
        setConds(false)
      },
      onConditions: () => setConds((c) => !c),
      onChange: setBlock,
      onMove: (d) => move(b.id, d),
      onDuplicate: () => duplicate(b.id),
      onDelete: () => remove(b.id),
      onDropBase: (from, v) => dropBase(b.id, from, v)
    }
  }
  const row = (b: FBlock, n: number) => <RuleRow key={b.id} {...card(b)} n={n} selected={sel?.id === b.id} />

  /** Puts an item in the loot scene (or picks it, if it lies there already). */
  function showItem(text: string) {
    const b = bases.find((x) => x.name.toLowerCase() === text.trim().toLowerCase())
    if (!b) return false
    const at = loot.findIndex((l) => l.base === b.name)
    if (at < 0) setLoot((l) => [dropOf(b, area), ...l])
    setPicked(at < 0 ? 0 : at)
    setFind('')
    return true
  }

  return (
    <SoundsCtx.Provider value={sounds}>
    <NamesCtx.Provider value={names}>
    <div className="fx book">
      <div className="fx-cover" />
          <nav className="fx-tabs" data-pad-tabs=".fx-tab">
              {textMode == null && [EVERYTHING, ...tabs].map((t) => (
                <button key={t} title={TAB_NAMES[t as Tab] ?? t} aria-label={TAB_NAMES[t as Tab] ?? t} className={`fx-tab t-${t}${tab === t ? ' active' : ''}`} onClick={() => (setTab(t as Tab), setSel(null), setSearch(''))}>
                  <i />
                </button>
              ))}
          </nav>

          <main className="fx-main" ref={middle}>
            <header className="fx-head">
              <h1 className="bk-title" title={name}>{name.replace(/\.filter$/i, '')}</h1>
              <small>
                {online ? 'followed online, read-only' : `${doc.blocks.length} rules`}
                {changes > 0 && <b> · {changes} unsaved change{changes > 1 ? 's' : ''}</b>}
              </small>
              <h2 className="bk-title fx-where">{textMode != null ? 'Text view' : scene ? 'What drops' : (TAB_NAMES[tab as Tab] ?? tab)}</h2>
            </header>
            {err && <div className="notice notice-error fx-msg" title="Click to hide" onClick={() => setErr(null)}>{err}</div>}
            {msg && <div className="notice fx-msg" title="Click to hide" onClick={() => setMsg(null)}>{msg}</div>}
            {problems.length > 0 && (
              <div className="notice notice-error">
                {problems.length} rule{problems.length > 1 ? 's need' : ' needs'} fixing before saving:{' '}
                {problems.slice(0, 5).map((b) => (
                  <button key={b.id} className="btn tiny" onClick={() => (goTo(b.id), setConds(true))}>
                    {blockLabel(b)}: {problemsOf(b)[0]}
                  </button>
                ))}
              </div>
            )}
            {textMode != null ? (
              <textarea className="input mono code fx-text" value={textMode} readOnly={online} spellCheck={false} onChange={(e) => setTextMode(e.target.value)} />
            ) : scene ? (
              <>
                <div className="fx-bar">
                  <NameInput
                    className="input fx-find"
                    from="bases"
                    placeholder="Find an item, e.g. Divine Orb"
                    value={find}
                    onChange={setFind}
                    onPick={showItem}
                    onKeyDown={(e) => e.key === 'Enter' && !showItem(find) && setErr(`No item called "${find}"`)}
                  />
                  <span className="grow" />
                  <label className="small">
                    Area level{' '}
                    <input className="input num" type="number" min={1} max={100} value={area} onChange={(e) => setArea(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
                  </label>
                  <button className="btn small" title="The same set of typical drops every time" onClick={() => (setLoot(showcase(bases, area)), setPicked(null))}>Typical loot</button>
                  <button className="btn small" title="A random pile, as an area of this level drops it" onClick={() => (setLoot(randomLoot(bases, area)), setPicked(null))}>Random loot</button>
                  <button className="btn small" onClick={() => setShowHidden(!showHidden)}>Hidden items: {showHidden ? 'shown' : 'off'}</button>
                  <button className="btn small" title="The ground the loot lies on" onClick={() => setGround(GROUNDS[(GROUNDS.indexOf(ground) + 1) % GROUNDS.length])}>{ground}</button>
                </div>
                <div className={`ground fx-ground g-${ground}`} onClick={(e) => e.target === e.currentTarget && setPicked(null)}>
                  {loot.map((it, i) => {
                    const res = results[i]
                    if (!res) return null
                    const hidden = res.style.vis === 'Hide'
                    if (hidden && !showHidden && picked !== i) return null
                    return (
                      <ItemLabel key={i} style={res.style} text={labelText(it)} hidden={hidden} selected={picked === i} onClick={() => setPicked(picked === i ? null : i)} title={`${it.rarity} ${it.cls} · item level ${it.ilvl}${res.style.sound ? ' · ' + res.style.sound : ''}`} />
                    )
                  })}
                </div>
                <div className="muted small fx-note">
                  {results.filter((r) => r.style.vis === 'Hide').length} of {loot.length} items hidden. To test one of yours, copy it in game (Ctrl+C) and press Ctrl+V here.
                </div>
              </>
            ) : (
              <>
                <div className="fx-bar">
                  <input className="input fx-find" placeholder="Search every rule, e.g. Divine Orb" value={search} onChange={(e) => setSearch(e.target.value)} />
                  <span className="muted small">
                    {search ? `${found.length} rule${found.length === 1 ? '' : 's'}` : !online && part?.rows.some((r) => r.tiers) ? 'Drag an item to another tier to change how it drops' : 'The first rule that fits an item decides how it looks'}
                  </span>
                  <span className="grow" />
                  {!online && !search && part && <button className="btn small" onClick={addRule}>Add rule</button>}
                </div>
                {!search && tabParts.length > 1 && (
                  <div className="fx-parts" data-pad-tabs=".fx-part">
                    {tabParts.map((p) => (
                      <button key={p.key} className={`fx-part${p === part ? ' active' : ''}`} title={p.section} onClick={() => (setPartOf((o) => ({ ...o, [p.tab]: p.key })), setSel(null))}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="fx-list">
                  {search
                    ? found.slice(0, 120).map((b, i) => row(b, i + 1))
                    : part?.rows.map((r, i) =>
                        r.rule ? (
                          row(r.rule, i + 1)
                        ) : (
                          <TierBoard
                            key={'t' + r.tiers[0].b.id}
                            tiers={r.tiers}
                            readOnly={online}
                            sel={sel}
                            find=""
                            onSelect={(tid, v) => {
                              setSel(sel?.id === tid && sel.base === v ? null : { id: tid, base: v })
                              setConds(false)
                            }}
                            onDrop={(to, from, v) => toTier(r.tiers, to, from, v)}
                            onAddTier={() => {
                              const n = addTier(doc, r.tiers.map((t) => t.b.id))
                              update(() => n.doc)
                              setSel({ id: n.id })
                            }}
                            tools={card}
                          />
                        )
                      )}
                  {search && found.length > 120 && <div className="muted small">Showing the first 120. Type more to narrow it down.</div>}
                </div>
              </>
            )}
          </main>

          <aside className="fx-side">
            <div className="fx-page">
            {textMode != null && (
              <div className="fx-none">
                <h3>The whole file</h3>
                <p className="muted">{online ? "This filter is followed online, so its text can't be changed." : 'Edit any line directly. Apply puts it in the book, then press Save to write the file.'}</p>
                {!online && (
                  <button
                    className="btn primary"
                    onClick={() => {
                      update(() => parseFilter(textMode))
                      setTextMode(null)
                      setMsg('Text applied; press Save to write it')
                    }}
                  >
                    Apply text
                  </button>
                )}
              </div>
            )}
            {textMode == null && !block && !item && (
              <div className="fx-none">
                <h3>{scene ? 'Pick an item' : 'Pick a tier or rule'}</h3>
                <p className="muted">{scene ? 'Click any item on the ground to change how it looks, or to hide it.' : 'Click a tier, a rule or a single item to change how it looks.'}</p>
              </div>
            )}
            {textMode == null && (block || item) && (
              <>
                <div className={`ground g-${ground} fx-demo`}>
                  <ItemLabel style={scene && pickedRes ? pickedRes.style : blockStyle(block!)} text={item ? labelText(item) : (base ?? (tier ? (tier.items[0] ?? tier.name) : blockLabel(block!)))} hidden={(scene ? pickedRes?.style.vis : block?.vis) === 'Hide'} />
                </div>
                <h3>{item ? (item.name ?? item.base) : (base ?? tier?.name ?? blockLabel(block!))}</h3>
                {item && (
                  <div className="muted small">
                    {[item.rarity, item.cls, `item level ${item.ilvl}`, item.stack && `stack of ${item.stack}`, item.waystoneTier && `tier ${item.waystoneTier}`, item.quality && `quality ${item.quality}`, item.identified === false && 'unidentified'].filter(Boolean).join(' · ')}
                  </div>
                )}
                {!item && base && others.length > 0 && (
                  <div className="muted small">
                    In {tier?.name ?? 'a rule'} with {others.slice(0, 2).join(', ')}
                    {others.length > 2 && ` and ${others.length - 2} more`}
                  </div>
                )}
                {!item && !base && tier && <div className="muted small">Everything in this tier drops like this</div>}
                {online && <div className="muted small">This filter is followed online, so it can't be changed. Press Save as copy to edit your own.</div>}

                {block && base && shared && !online && (
                  <div className="fx-scope">
                    <span>Change this for</span>
                    <span className="fx-switch two">
                      <button className={only ? 'on' : ''} title={base} onClick={() => setOnly(true)}>Only {base}</button>
                      <button className={only ? '' : 'on'} onClick={() => setOnly(false)}>{others.length ? `All ${others.length + 1} items` : 'The whole rule'}</button>
                    </span>
                  </div>
                )}
                {base && set && tier && !online && (
                  <div className="sp-row">
                    <span>Tier</span>
                    <GameSelect
                      value={String(tier.b.id)}
                      placeholder="Tier"
                      groups={[{ label: '', options: set.filter((t) => t === tier || t.empty || !t.b.disabled).map((t) => ({ value: String(t.b.id), label: t.name, note: t.b.vis === 'Hide' ? 'hidden' : undefined })) }]}
                      onChange={(v) => toTier(set, set.find((t) => String(t.b.id) === v)!, tier.b.id, base)}
                    />
                  </div>
                )}

                {block ? (
                  <>
                    <StylePanel b={block} readOnly={online} palette={palette} onChange={change} />
                    <div className="fx-foot">
                      {!online && was && lookOf(was) !== lookOf(block) && <button className="btn small" title="Back to how the file has it" onClick={() => update((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === block.id ? resetLook(b, was) : b)) }))}>Reset look</button>}
                      <span className="grow" />
                      {scene && <button className="btn small" onClick={() => goTo(block.id)}>Show the rule</button>}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="small">No rule matches this item, so the game shows it with its own label.</p>
                    {!online && <button className="btn small" onClick={() => styleNew(item!.base)}>Give it a rule</button>}
                  </>
                )}

                {scene && pickedRes && pickedRes.blocks.length > 1 && (
                  <div className="fx-also">
                    <span className="muted small">Also styled by, earlier in the filter:</span>
                    {pickedRes.blocks.slice(0, -1).map((x) => {
                      const b = doc.blocks.find((y) => y.id === x)!
                      return <button key={x} className="btn tiny" onClick={() => goTo(x)}>{b.sub ?? b.section}</button>
                    })}
                  </div>
                )}
                {scene && pickedRes && pickedRes.unknown.length > 0 && <div className="muted small">Not checked here: {pickedRes.unknown.join(', ')}</div>}
              </>
            )}
            </div>
          </aside>

          <footer className="fx-plaque">
            {saveAs == null ? (
              <>
                <button className="btn" data-pad-action="undo" disabled={!history.length} onClick={undo} title={keys.undo}>Undo</button>
                <button className="btn" data-pad-action="revert" disabled={!changes} onClick={() => load(file, online)}>Revert</button>
                <button className="btn" onClick={() => setTextMode(textMode == null ? serializeFilter(doc) : null)}>{textMode == null ? 'Text view' : 'Back to the editor'}</button>
                <button className="btn" onClick={() => setSaveAs((online ? name : file.replace(/\.filter$/i, '')) + ' (custom)')}>Save as copy…</button>
                {!online && <button className="btn primary" data-pad-action="save" disabled={!changes} onClick={save}>Save</button>}
              </>
            ) : (
              <form onSubmit={(e) => (e.preventDefault(), saveCopy(saveAs))}>
                <input className="input" autoFocus value={saveAs} onChange={(e) => setSaveAs(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setSaveAs(null)} />
                <button className="btn primary" disabled={!saveAs.trim()}>Save copy</button>
                <button type="button" className="btn" onClick={() => setSaveAs(null)}>Cancel</button>
              </form>
            )}
          </footer>
          <WinControls />
          <EditorMenu title="Filter Editor" />
    </div>
    </NamesCtx.Provider>
    </SoundsCtx.Provider>
  )
}

/** A rule without one of its items; commented out if that was the last, as an empty list isn't valid. */
function without(b: FBlock, value: string): FBlock {
  const conds = b.conds.map((c) => (c.key === 'BaseType' && c.values.includes(value) ? makeLine(c.key, c.op, c.values.filter((v) => v !== value), c.count) : c))
  return { ...b, dirty: true, conds, disabled: b.disabled || conds.some((c) => c.key === 'BaseType' && !c.values.length) || undefined }
}

/** Rebuild a condition's line text after its values changed. */
function fix<T extends { key: string; op: string; values: string[]; count?: number; raw: string }>(c: T): T {
  if (c.raw) return c
  const vals = c.values.map((v) => `"${v}"`)
  return { ...c, raw: '\t' + [c.key, c.op ? c.op + (c.count ?? '') : '', ...vals].filter(Boolean).join(' ') }
}
