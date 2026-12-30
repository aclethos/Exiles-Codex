import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ago, gemName, unwrap, useLoad } from '../lib'
import { Empty, Notice, Section, StatRow } from '../components/Ui'
import GemPicker from '../components/GemPicker'
import GameText from '../components/GameText'
import { isMeta, supportProblem } from '../../../shared/gemRules'
import type { BuildCategories, BuildFile, BuildSkill, BuildSummary, GemData, GemInfo } from '../../../shared/types'
import SkillPanel, { type SpiritView } from '../components/SkillPanel'
import DpsSim, { useSim } from '../components/DpsSim'
import SimInventory from '../components/SimInventory'
import PadHints from '../components/PadHints'
import { usePadSwap } from '../pad'

type Summary = BuildSummary

/** Remembered open/closed state for class and category dropdowns. */
function useOpenSet(key: string) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]))
  const toggle = (name: string, force?: boolean) =>
    setOpen((o) => {
      const n = new Set(o)
      if (force ?? !n.has(name)) n.add(name)
      else n.delete(name)
      localStorage.setItem(key, JSON.stringify([...n]))
      return n
    })
  return [open, toggle] as const
}

export default function BuildsView() {
  const list = useLoad(() => window.poe.builds.list(), ['builds:changed'])
  const cats = useLoad(() => window.poe.builds.categories(), ['builds:changed'])
  const [selected, setSelected] = useState<string | null>(null)
  const gems = useLoad(() => window.poe.gems.data())
  const [open, toggle] = useOpenSet('builds.openClasses') // class names, and "Class/Category" keys
  const [err, setErr] = useState<string | null>(null)

  // Group by base class (from the ascendancy id, e.g. "Duelist1" -> Duelist), newest first inside.
  const ascOf = (id?: string) => gems.data?.ascendancies.find((a) => a.id === id)
  const classOf = (b: Summary) => ascOf(b.ascendancy)?.className ?? b.ascendancy?.replace(/\d+$/, '') ?? 'No class'
  const groups = useMemo(() => {
    const by = new Map<string, Summary[]>()
    for (const b of list.data ?? []) by.set(classOf(b), [...(by.get(classOf(b)) ?? []), b])
    return [...by.entries()]
      .sort(([a], [b]) => (a === 'No class' ? 1 : b === 'No class' ? -1 : a.localeCompare(b)))
      .map(([name, builds]) => ({ name, builds: builds.sort((x, y) => y.mtime - x.mtime) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, gems.data])

  async function saveCats(next: BuildCategories) {
    const r = await window.poe.builds.setCategories(next)
    if (r.ok) cats.setData(r.data)
    else setErr(r.error)
  }
  const c = cats.data ?? { byClass: {}, assign: {} }
  const api: CatApi = {
    add: (cls, name) => {
      const n = name.trim()
      if (!n) return
      if ((c.byClass[cls] ?? []).some((x) => x.toLowerCase() === n.toLowerCase())) return setErr(`${cls} already has "${n}"`)
      setErr(null)
      saveCats({ ...c, byClass: { ...c.byClass, [cls]: [...(c.byClass[cls] ?? []), n] } })
      toggle(`${cls}/${n}`, true)
    },
    remove: (cls, name) => {
      // Only this class's builds lose the category; a same-named one in another class is untouched.
      const inClass = new Set((list.data ?? []).filter((b) => classOf(b) === cls).map((b) => b.file))
      const assign = Object.fromEntries(Object.entries(c.assign).filter(([f, v]) => !(v === name && inClass.has(f))))
      saveCats({ byClass: { ...c.byClass, [cls]: (c.byClass[cls] ?? []).filter((x) => x !== name) }, assign })
    },
    move: (file, cat) => {
      const assign = { ...c.assign }
      if (cat) assign[file] = cat
      else delete assign[file]
      saveCats({ ...c, assign })
    }
  }

  if (selected) return <BuildEditor file={selected} onBack={() => setSelected(null)} />

  return (
    <>
      <ImportBox onImported={(f) => setSelected(f)} />
      <Section title="Skill Preview" right={<button className="btn small" onClick={() => void window.poe.skills.open().then((r) => !r.ok && setErr(r.error))}>Open</button>}>
        <p className="muted small">Every skill in the game, with its preview video and tooltip. No gem needed.</p>
      </Section>
      <Section
        title="Build Planner"
        right={
          <>
            <button className="btn small" onClick={() => window.poe.builds.openFolder()}>Folder</button>
            <button
              className="btn small"
              onClick={async () => {
                const r = await window.poe.builds.create({ name: 'New Build', passives: [], skills: [] })
                if (r.ok) setSelected(r.data.file)
              }}
            >
              New
            </button>
          </>
        }
      >
        {list.error && <Notice kind="error">{list.error}</Notice>}
        {err && <Notice kind="error">{err}</Notice>}
        {list.data?.length === 0 && <Empty>No .build files yet. Import one above or create a new one.</Empty>}
        {groups.map((grp) => (
          <ClassGroup
            key={grp.name}
            name={grp.name}
            builds={grp.builds}
            categories={c.byClass[grp.name] ?? []}
            assign={c.assign}
            open={open}
            toggle={toggle}
            api={api}
            row={(b, catList) => (
              <BuildRow
                key={b.file}
                b={b}
                ascName={ascOf(b.ascendancy)?.name}
                categories={catList}
                current={c.assign[b.file]}
                onOpen={() => setSelected(b.file)}
                onMove={(cat) => api.move(b.file, cat)}
                onDeleted={() => (list.reload(), cats.reload())}
              />
            )}
          />
        ))}
      </Section>
    </>
  )
}

interface CatApi {
  add: (cls: string, name: string) => void
  remove: (cls: string, name: string) => void
  move: (file: string, cat: string | null) => void
}

const DRAG = 'application/x-poe-build'

/** Lets a header or list take dropped build rows. */
function dropProps(onDrop: (file: string) => void, setOver: (v: boolean) => void) {
  return {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG)) return
      e.preventDefault()
      e.stopPropagation()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      const f = e.dataTransfer.getData(DRAG)
      setOver(false)
      if (!f) return
      e.preventDefault()
      e.stopPropagation()
      onDrop(f)
    }
  }
}

function ClassGroup({
  name,
  builds,
  categories,
  assign,
  open,
  toggle,
  api,
  row
}: {
  name: string
  builds: Summary[]
  categories: string[]
  assign: Record<string, string>
  open: Set<string>
  toggle: (k: string, force?: boolean) => void
  api: CatApi
  row: (b: Summary, cats: string[]) => ReactNode
}) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [over, setOver] = useState<string | null>(null)
  const isOpen = open.has(name)
  const inCat = (cat: string) => builds.filter((b) => assign[b.file] === cat)
  const loose = builds.filter((b) => !assign[b.file] || !categories.includes(assign[b.file]))

  return (
    <div className="class-group">
      <button className={`class-head ${isOpen ? 'open' : ''}`} onClick={() => toggle(name)}>
        <span className="caret">{isOpen ? '▾' : '▸'}</span>
        <span>{name}</span>
        <span className="muted small">
          {builds.length} build{builds.length === 1 ? '' : 's'}
          {categories.length ? ` · ${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}` : ''}
        </span>
      </button>
      {isOpen && (
        <div className="class-body">
          <div className="cat-tools">
            {adding ? (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault()
                  api.add(name, text)
                  setText('')
                  setAdding(false)
                }}
              >
                <input className="input" autoFocus maxLength={40} placeholder="Category name, e.g. Bleed" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)} />
                <button className="btn tiny primary" disabled={!text.trim()}>Add</button>
                <button type="button" className="btn tiny" onClick={() => setAdding(false)}>Cancel</button>
              </form>
            ) : (
              <button className="btn tiny" onClick={() => setAdding(true)}>+ Add category</button>
            )}
          </div>

          {categories.map((cat) => {
            const key = `${name}/${cat}`
            const items = inCat(cat)
            return (
              <div key={cat} className="cat-group">
                <div className={`cat-head ${open.has(key) ? 'open' : ''} ${over === cat ? 'over' : ''}`} onClick={() => toggle(key)} {...dropProps((f) => (api.move(f, cat), toggle(key, true)), (v) => setOver(v ? cat : null))}>
                  <span className="caret">{open.has(key) ? '▾' : '▸'}</span>
                  <span className="cat-name">{cat}</span>
                  <span className="muted small">{items.length}</span>
                  <span className="grow" />
                  <button
                    className="cat-x"
                    title={`Remove the "${cat}" category (its builds stay, uncategorised)`}
                    onClick={(e) => {
                      e.stopPropagation()
                      api.remove(name, cat)
                    }}
                  >
                    ×
                  </button>
                </div>
                {open.has(key) && (
                  <ul className="list cat-list">
                    {items.length === 0 && <li className="muted small cat-empty">Drag builds here, or use the folder button on a build.</li>}
                    {items.map((b) => row(b, categories))}
                  </ul>
                )}
              </div>
            )
          })}

          <ul className={`list ${over === '' ? 'over' : ''}`} {...dropProps((f) => api.move(f, null), (v) => setOver(v ? '' : null))}>
            {categories.length > 0 && loose.length > 0 && <li className="muted small cat-label">Uncategorised</li>}
            {loose.map((b) => row(b, categories))}
          </ul>
        </div>
      )}
    </div>
  )
}

function BuildRow({
  b,
  ascName,
  categories,
  current,
  onOpen,
  onMove,
  onDeleted
}: {
  b: Summary
  ascName?: string
  categories: string[]
  current?: string
  onOpen: () => void
  onMove: (cat: string | null) => void
  onDeleted: () => void
}) {
  const [menu, setMenu] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menu])

  return (
    <li
      className="list-item"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG, b.file)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onClick={onOpen}
    >
      <button
        className="tree-btn"
        title="Open the passive tree"
        onClick={async (e) => {
          e.stopPropagation()
          const r = await window.poe.tree.open(b.file)
          if (!r.ok) alert(r.error)
        }}
      >
        <TreeIcon />
      </button>
      <div className="list-main grow">
        <span className="item-name">{b.name}</span>
        <span className="muted">
          {ascName ?? b.ascendancy ?? 'No ascendancy'} · {b.author ?? 'unknown author'}
        </span>
      </div>
      <div className="list-side">
        {b.error ? (
          <span className="bad">{b.error}</span>
        ) : (
          <span className="muted">
            {b.skillCount} skills · {b.passiveCount} passives
          </span>
        )}
        <span className="muted small">{ago(b.mtime)}</span>
      </div>
      {categories.length > 0 && (
        <div className="move-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
          <button className="del-btn" title="Move to a category" onClick={() => setMenu((m) => !m)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" d="M3.5 6.5h6l2 2h9v10h-17z" />
            </svg>
          </button>
          {menu && (
            <ul className="move-menu">
              <li className="muted small">Move to…</li>
              {categories.map((cat) => (
                <li key={cat} className={cat === current ? 'cur' : ''} onClick={() => (onMove(cat), setMenu(false))}>
                  {cat}
                </li>
              ))}
              <li className={!current ? 'cur' : ''} onClick={() => (onMove(null), setMenu(false))}>
                Uncategorised
              </li>
            </ul>
          )}
        </div>
      )}
      <DeleteBuild file={b.file} icon onDone={onDeleted} />
    </li>
  )
}

function ImportBox({ onImported }: { onImported: (file: string) => void }) {
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const settings = useLoad(() => window.poe.settings.get())

  // .build files picked up from Downloads by the main process.
  useEffect(
    () =>
      window.poe.on('builds:imported', (p) => {
        const r = p as { name?: string; file?: string; error?: string }
        if (r.error) setMsg({ kind: 'error', text: `From Downloads: ${r.error}` })
        else {
          setMsg({ kind: 'info', text: `Imported "${r.name}" from Downloads.` })
          if (r.file) onImported(r.file)
        }
      }),
    []
  )

  async function fetchUrl() {
    setMsg(null)
    setBusy(true)
    const r = await window.poe.builds.importUrl(url)
    setBusy(false)
    if (!r.ok) return setMsg({ kind: 'error', text: r.error })
    const names = r.data.builds.map((b) => `"${b.name}"`).join(', ')
    setMsg({ kind: 'info', text: `Imported ${r.data.builds.length > 1 ? `${r.data.builds.length} builds: ` : ''}${names}. ${r.data.notes.join(' ')}`.trim() })
    setUrl('')
    if (r.data.builds[0]) onImported(r.data.builds[0].file)
  }

  async function addText(t: string, label = 'pasted JSON') {
    setMsg(null)
    const r = await window.poe.builds.importText(t)
    if (!r.ok) return setMsg({ kind: 'error', text: `${label}: ${r.error}` })
    setMsg({ kind: 'info', text: `Imported "${r.data.name}"` })
    setText('')
    onImported(r.data.file)
  }

  async function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setOver(false)
    for (const f of [...e.dataTransfer.files]) {
      if (!f.name.toLowerCase().endsWith('.build')) {
        setMsg({ kind: 'error', text: `${f.name} isn't a .build file` })
        continue
      }
      await addText(await f.text(), f.name)
    }
  }

  return (
    <Section title="Import">
      <div
        className={`drop-zone ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <div className="row">
          <input
            className="input grow"
            placeholder="Maxroll or Mobalytics build link, or a .build URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && url && fetchUrl()}
          />
          <button className="btn" disabled={!url || busy} onClick={fetchUrl}>
            {busy ? 'Fetching…' : 'Fetch'}
          </button>
        </div>
        <div className="row">
          <textarea className="input grow mono" rows={2} placeholder="…or paste .build JSON, or drop .build files here" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" disabled={!text} onClick={() => addText(text)}>Add</button>
        </div>
        <label className="field inline" style={{ marginTop: 4 }}>
          <input
            type="checkbox"
            checked={Boolean(settings.data?.importDownloads)}
            onChange={async (e) => {
              const r = await window.poe.settings.update({ importDownloads: e.target.checked })
              if (r.ok) settings.setData(r.data)
            }}
          />
          <span className="muted small">Import .build files that land in Downloads (for build downloads from other sites)</span>
        </label>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </Section>
  )
}

function TreeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M12 20V13M12 13L6.5 8.5M12 13l5.5-4.5M6.5 8.5V4.5M17.5 8.5V4.5" />
      </g>
      <g fill="currentColor">
        <circle cx="12" cy="20" r="2.4" />
        <circle cx="12" cy="13" r="2.2" />
        <circle cx="6.5" cy="8.5" r="2" />
        <circle cx="17.5" cy="8.5" r="2" />
        <circle cx="6.5" cy="4" r="1.7" />
        <circle cx="17.5" cy="4" r="1.7" />
      </g>
    </svg>
  )
}

type Msg = { kind: 'info' | 'error'; text: string } | null

/** Delete with an inline "are you sure" (a native dialog would blur and hide the overlay). */
function DeleteBuild({ file, icon, onDone, onError }: { file: string; icon?: boolean; onDone: () => void; onError?: (e: string) => void }) {
  const [asking, setAsking] = useState(false)
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  if (!asking)
    return (
      <button
        className={icon ? 'del-btn' : 'btn small danger'}
        title="Delete this build (goes to the Recycle Bin)"
        onClick={(e) => {
          stop(e)
          setAsking(true)
        }}
      >
        {icon ? <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" /></svg> : 'Delete'}
      </button>
    )
  return (
    <span className="del-ask" onClick={stop}>
      <span className="small">Delete?</span>
      <button
        className="btn tiny danger"
        onClick={async () => {
          const r = await window.poe.builds.remove(file)
          setAsking(false)
          if (r.ok) onDone()
          else if (onError) onError(r.error)
          else alert(r.error)
        }}
      >
        Yes
      </button>
      <button className="btn tiny" onClick={() => setAsking(false)}>
        No
      </button>
    </span>
  )
}

function BuildEditor({ file, onBack }: { file: string; onBack: () => void }) {
  const [build, setBuild] = useState<BuildFile | null>(null)
  const [raw, setRaw] = useState<string | null>(null)
  const [rev, setRev] = useState(0) // Quick skills / gear changed the saved files
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)
  const [editing, setEditing] = useState({ details: false, skills: false, gear: false })
  const [sim, setSim] = useState(() => localStorage.getItem('builds.simOpen') === '1')
  useEffect(() => localStorage.setItem('builds.simOpen', sim ? '1' : '0'), [sim])
  const [skillsOpen, setSkillsOpen] = useState(() => localStorage.getItem('builds.skillsOpen') !== '0')
  useEffect(() => localStorage.setItem('builds.skillsOpen', skillsOpen ? '1' : '0'), [skillsOpen])
  const simApi = useSim(file, Boolean(build?.ascendancy), sim && !dirty)
  const simRef = useRef(simApi)
  simRef.current = simApi
  // Spirit the saved build needs, from Path of Building (again after each save, or gear change)
  const [spirit, setSpirit] = useState<SpiritView>({ state: 'loading' })
  const gearKey = JSON.stringify(simApi.sim?.items ?? {}) + (simApi.sim?.gemLevel ?? '') + (simApi.sim?.level ?? '')
  useEffect(() => {
    if (dirty || !build) return
    let live = true
    setSpirit((s) => (s.state === 'ok' ? s : { state: 'loading' }))
    window.poe.sim.spirit(file).then((r) => {
      if (!live) return
      setSpirit(r.ok ? { state: 'ok', ...r.data } : { state: 'error', message: r.error })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, dirty, raw, gearKey, build === null, rev])
  const gems = useLoad(() => window.poe.gems.data())
  // Class groups start collapsed; which ones are open is remembered.
  const [open, setOpen] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem('builds.openClasses') ?? '[]') as string[]))
  const toggleGroup = (name: string) =>
    setOpen((o) => {
      const n = new Set(o)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      localStorage.setItem('builds.openClasses', JSON.stringify([...n]))
      return n
    })
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty

  async function load() {
    try {
      setBuild(unwrap(await window.poe.builds.read(file)))
      setDirty(false)
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message })
    }
  }

  useEffect(() => {
    load()
    // Live reload when the file changes on disk, unless there are unsaved edits.
    return window.poe.on('builds:changed', () => {
      if (!dirtyRef.current) load()
      else setMsg({ kind: 'info', text: 'File changed on disk. Save to overwrite it, or Revert to load it.' })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  useEffect(
    () =>
      window.poe.on('quick:done', (p) => {
        const d = p as { file: string; text: string }
        if (d.file !== file) return
        if (!dirtyRef.current) void load()
        void simRef.current.reload()
        setRev((n) => n + 1)
        setMsg({ kind: 'info', text: d.text })
        showMsg()
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [file]
  )
  // the tree window saved this build: its passives and attributes change the numbers
  useEffect(
    () =>
      window.poe.on('tree:saved', (p) => {
        if ((p as { file: string }).file !== file) return
        void simRef.current.reload()
        setRev((n) => n + 1)
      }),
    [file]
  )
  // a timeless jewel changed from the tree window, or a correction to one
  useEffect(
    () =>
      window.poe.on('timeless:changed', (p) => {
        const f = (p as { file?: string }).file
        if (f && f !== file) return
        void simRef.current.reload()
        setRev((n) => n + 1)
      }),
    [file]
  )
  // The tree window is being edited: count its changes as they are made. A calculation takes seconds,
  // so changes made during one wait for it and are then counted together.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    let running = false
    let again = false
    let gone = false
    const recalc = async () => {
      if (gone) return
      if (running) return void (again = true)
      running = true
      await simRef.current.run()
      running = false
      if (again) {
        again = false
        void recalc()
      }
    }
    const off = window.poe.on('tree:draft', (p) => {
      if ((p as { file: string }).file !== file) return
      clearTimeout(t)
      t = setTimeout(recalc, 400)
    })
    return () => {
      gone = true
      clearTimeout(t)
      off()
    }
  }, [file])
  const padSwap = usePadSwap()
  // the message is at the top of the editor; the buttons are further down
  const showMsg = () => setTimeout(() => document.querySelector('.panel-body .notice')?.scrollIntoView({ block: 'center' }), 50)
  const quick = async (kind: 'skills' | 'gear') => {
    if (dirty || raw !== null) {
      setMsg({ kind: 'error', text: `Save or revert your changes first, then press Quick ${kind}.` })
      return showMsg()
    }
    const r = await window.poe.quick.start(kind, file)
    setMsg(r.ok ? null : { kind: 'error', text: r.error })
    if (!r.ok) showMsg()
  }

  if (!build) return msg ? <Notice kind="error">{msg.text}</Notice> : null

  const patch = (p: Partial<BuildFile>) => {
    setBuild({ ...build, ...p })
    setDirty(true)
  }
  const toggle = (k: keyof typeof editing) => setEditing((e) => ({ ...e, [k]: !e[k] }))
  const editBtn = (k: keyof typeof editing) => (
    <button className={`btn tiny ${editing[k] ? 'primary' : ''}`} onClick={() => toggle(k)}>
      {editing[k] ? 'Done' : 'Edit'}
    </button>
  )

  async function save() {
    let data = build!
    if (raw !== null) {
      try {
        data = JSON.parse(raw)
      } catch {
        return setMsg({ kind: 'error', text: 'Raw JSON is invalid' })
      }
    }
    const r = await window.poe.builds.write(file, data)
    if (r.ok) {
      setDirty(false)
      setBuild(data)
      setRaw(null)
      setEditing({ details: false, skills: false, gear: false })
      setMsg({ kind: 'info', text: 'Saved. Reopen the Build Planner in game to see the change.' })
    } else setMsg({ kind: 'error', text: r.error })
  }

  return (
    <>
      <div className="row toolbar build-bar">
        <button className="btn small" onClick={onBack}>‹ Back</button>
        <span className="grow" />
        {dirty && <span className="bad small" title="This build has unsaved changes">Unsaved</span>}
        <button
          className="btn small"
          title="Edit the passive tree beside this panel; the DPS simulator follows your changes"
          onClick={async () => {
            const r = await window.poe.tree.open(file, true)
            if (!r.ok) setMsg({ kind: 'error', text: r.error })
          }}
        >
          Passive tree
        </button>
        <DeleteBuild file={file} onDone={onBack} onError={(text) => setMsg({ kind: 'error', text })} />
        <button className="btn small" onClick={() => setRaw(raw === null ? JSON.stringify(build, null, 2) : null)}>
          {raw === null ? 'Raw JSON' : 'Form'}
        </button>
        <button className="btn small" disabled={!dirty && raw === null} onClick={() => (setRaw(null), load())}>Revert</button>
        <button className="btn small primary" disabled={!dirty && raw === null} onClick={save}>Save</button>
      </div>
      {padSwap && <PadHints items={[['swap', 'Swap to the passive tree']]} />}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {raw !== null ? (
        <textarea className="input mono code" value={raw} onChange={(e) => setRaw(e.target.value)} spellCheck={false} />
      ) : (
        <>
          <Section title="Details" right={editBtn('details')}>
            <Details build={build} edit={editing.details} gems={gems.data} patch={patch} />
          </Section>

          <Section
            title="Skills"
            right={
              <>
                <span className="qc-need qc-beside">Your skill gems must be in your inventory to copy their support gems.</span>
                <button className="btn tiny" title="Copy your gems in game, one after another, straight into this build" onClick={() => quick('skills')}>Quick skills</button>
                {editBtn('skills')}
              </>
            }
            open={skillsOpen} onToggle={() => setSkillsOpen((v) => !v)}>
            {gems.error && <Notice kind="error">Gem list: {gems.error}</Notice>}
            <Skills skills={build.skills ?? []} edit={editing.skills} gems={gems.data} onChange={(skills) => patch({ skills })} spirit={dirty ? { state: 'stale' } : spirit} />
          </Section>

          <Section title="Gear" right={<button className="btn tiny" title="Copy your gear in game, one piece after another, straight into this build" onClick={() => quick('gear')}>Quick gear</button>}>
            <SimInventory api={simApi} slots={build.inventory_slots ?? []} onNotes={(inventory_slots) => patch({ inventory_slots })} />
          </Section>

          <Section title="DPS Simulator" right={<button className={`btn tiny ${sim ? 'primary' : ''}`} onClick={() => setSim((v) => !v)}>{sim ? 'Hide' : 'Open'}</button>}>
            {sim ? (
              dirty ? <Notice kind="info">Save the build first: the simulator works from the saved file.</Notice> : <DpsSim api={simApi} />
            ) : (
              <Empty>Works out this build's damage and defences with Path of Building's own engine, using gear you add here. Press Open.</Empty>
            )}
          </Section>
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------- details

function Details({ build, edit, gems, patch }: { build: BuildFile; edit: boolean; gems: GemData | null; patch: (p: Partial<BuildFile>) => void }) {
  const asc = gems?.ascendancies.find((a) => a.id === build.ascendancy)
  if (!edit)
    return (
      <>
        <StatRow label="Name" value={build.name || '—'} />
        <StatRow label="Author" value={build.author || '—'} />
        <StatRow label="Ascendancy" value={asc ? `${asc.name} (${asc.className})` : build.ascendancy || '—'} />
        <StatRow label="Guide link" value={build.link ? <span className="link-text">{build.link}</span> : '—'} />
        {build.description && (
          <div className="build-desc">
            <GameText text={build.description} />
          </div>
        )}
      </>
    )
  const classes = [...new Set((gems?.ascendancies ?? []).map((a) => a.className))]
  return (
    <>
      <Field label="Name" value={build.name} max={40} onChange={(v) => patch({ name: v })} />
      <Field label="Author" value={build.author ?? ''} onChange={(v) => patch({ author: v })} />
      <label className="field">
        <span className="stat-label">Ascendancy</span>
        <select className="input" value={build.ascendancy ?? ''} onChange={(e) => patch({ ascendancy: e.target.value })}>
          <option value="">None</option>
          {build.ascendancy && !asc && <option value={build.ascendancy}>{build.ascendancy}</option>}
          {classes.map((c) => (
            <optgroup key={c} label={c}>
              {gems!.ascendancies.filter((a) => a.className === c).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <Field label="Guide link" value={build.link ?? ''} onChange={(v) => patch({ link: v })} />
      <label className="field">
        <span className="stat-label">Description</span>
        <textarea className="input" rows={4} value={build.description ?? ''} onChange={(e) => patch({ description: e.target.value })} />
      </label>
    </>
  )
}

// ---------------------------------------------------------------- skills

function Skills({ skills, edit, gems, onChange, spirit }: { skills: BuildSkill[]; edit: boolean; gems: GemData | null; onChange: (s: BuildSkill[]) => void; spirit?: SpiritView }) {
  if (!edit && !skills.length) return <Empty>No skills. Press Edit to add some.</Empty>
  return <SkillPanel skills={skills} gems={gems} edit={edit} onChange={onChange} spirit={spirit} />
}

// ---------------------------------------------------------------- gear

type Slot = NonNullable<BuildFile['inventory_slots']>[number]

/** The slots the game's planner shows, in its order. Charms are Trinket1 at x 2-4 when the game writes them. */
const SLOTS: { id: string; x: number; label: string }[] = [
  { id: 'Weapon1', x: 0, label: 'Weapon' },
  { id: 'Offhand1', x: 0, label: 'Off-hand' },
  { id: 'Weapon2', x: 0, label: 'Weapon (swap)' },
  { id: 'Offhand2', x: 0, label: 'Off-hand (swap)' },
  { id: 'Helm1', x: 0, label: 'Helmet' },
  { id: 'BodyArmour1', x: 0, label: 'Body Armour' },
  { id: 'Gloves1', x: 0, label: 'Gloves' },
  { id: 'Boots1', x: 0, label: 'Boots' },
  { id: 'Amulet1', x: 0, label: 'Amulet' },
  { id: 'Ring1', x: 0, label: 'Left Ring' },
  { id: 'Ring2', x: 0, label: 'Right Ring' },
  { id: 'Belt1', x: 0, label: 'Belt' },
  { id: 'Flask1', x: 0, label: 'Life Flask' },
  { id: 'Flask1', x: 1, label: 'Mana Flask' },
  { id: 'Trinket1', x: 2, label: 'Charm 1' },
  { id: 'Trinket1', x: 3, label: 'Charm 2' },
  { id: 'Trinket1', x: 4, label: 'Charm 3' }
]

/** Older or other tools' slot names ("Helm", "Charm1" at x 0-2) mapped onto the game's. */
function canonical(s: Slot): { id: string; x: number } {
  const id = s.inventory_id
  const x = s.slot_x ?? 0
  if (id === 'Charm1') return { id: 'Trinket1', x: x + 2 }
  if (/^(Helm|BodyArmour|Gloves|Boots|Amulet|Belt)$/.test(id)) return { id: `${id}1`, x }
  if (id === 'Ring') return { id: 'Ring1', x }
  return { id, x }
}

export function slotLabel(s: Slot): string {
  const c = canonical(s)
  return SLOTS.find((d) => d.id === c.id && d.x === c.x)?.label ?? s.inventory_id
}

function Gear({ slots, edit, onChange }: { slots: Slot[]; edit: boolean; onChange: (s: Slot[]) => void }) {
  const key = (id: string, x: number) => `${id}@${x}`
  const find = (id: string, x: number) => slots.findIndex((s) => { const c = canonical(s); return c.id === id && c.x === x })

  if (!edit) {
    const filled = slots.filter((s) => s.additional_text?.trim() || s.unique_name)
    if (!filled.length) return <Empty>No gear notes. Press Edit to add some.</Empty>
    const order = (s: Slot) => { const c = canonical(s); const i = SLOTS.findIndex((d) => d.id === c.id && d.x === c.x); return i < 0 ? 99 : i }
    return (
      <div className="gear-list">
        {[...filled].sort((a, b) => order(a) - order(b)).map((s, i) => (
          <div key={i} className="gear-slot">
            <div className="row">
              <span className="stat-label">{slotLabel(s)}</span>
              {s.unique_name && <span className="unique-name">{s.unique_name}</span>}
              <span className="grow" />
              {s.level_interval && (
                <span className="muted small">
                  lvl {s.level_interval[0]}–{s.level_interval[1]}
                </span>
              )}
            </div>
            {s.additional_text?.trim() && (
              <div className="gear-note">
                <GameText text={s.additional_text} />
              </div>
            )}
          </div>
        ))}
      </div>
    )
  }

  function update(id: string, x: number, p: { unique_name?: string; additional_text?: string }) {
    const i = find(id, x)
    const cur: Slot = i >= 0 ? slots[i] : { inventory_id: id, slot_x: x, slot_y: 0 }
    const next: Slot = { ...cur, ...p }
    if (!next.unique_name) delete next.unique_name
    if (!next.additional_text) delete next.additional_text
    const empty = !next.unique_name && !next.additional_text
    if (i >= 0) onChange(empty ? slots.filter((_, j) => j !== i) : slots.map((s, j) => (j === i ? next : s)))
    else if (!empty) onChange([...slots, next])
  }

  // Every standard slot, plus any unusual ones the file already has.
  const extra = slots.filter((s) => { const c = canonical(s); return !SLOTS.some((d) => d.id === c.id && d.x === c.x) })
  const rows = [...SLOTS.map((d) => ({ ...d })), ...extra.map((s) => ({ id: s.inventory_id, x: s.slot_x ?? 0, label: s.inventory_id }))]
  return (
    <div className="gear-list">
      {rows.map((d) => {
        const i = find(d.id, d.x)
        const s = i >= 0 ? slots[i] : undefined
        return (
          <div key={key(d.id, d.x)} className="gear-slot edit">
            <div className="row">
              <span className="stat-label gear-label">{d.label}</span>
              <input className="input grow" placeholder="Unique item name (optional)" value={s?.unique_name ?? ''} onChange={(e) => update(d.id, d.x, { unique_name: e.target.value })} />
            </div>
            <textarea
              className="input gear-text"
              rows={Math.min(8, Math.max(2, (s?.additional_text ?? '').split('\n').length))}
              placeholder="Notes: base type, mods to look for…"
              value={s?.additional_text ?? ''}
              onChange={(e) => update(d.id, d.x, { additional_text: e.target.value })}
            />
          </div>
        )
      })}
    </div>
  )
}

function Field({ label, value, onChange, max }: { label: string; value: string; onChange: (v: string) => void; max?: number }) {
  return (
    <label className="field">
      <span className="stat-label">{label}</span>
      <input className="input" value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
