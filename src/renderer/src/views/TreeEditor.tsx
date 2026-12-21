// Visual passive tree editor for one .build file (opened in its own window: ?view=tree&file=…).
// Click a node to allocate it along the shortest path from what you have; click an allocated
// node to refund it and anything that loses its connection. Weapon-set modes mark nodes with
// the .build "weapon_set" field. Saves back to the same file, keeping notes on kept nodes.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from 'react'
import WinControls from '../components/WinControls'
import EditorMenu from '../components/EditorMenu'
import { unwrap } from '../lib'
import type { BuildFile, TreeAscendancy, TreeLayout, TreeNodeView } from '../../../shared/types'

type Mode = 0 | 1 | 2 | 3 // 0 = regular points, 1-3 = weapon set points (set 3 needs an ascendancy node such as Manifold Master)
/** An ascendancy node that grants a third weapon set (Master at Arms' Manifold Master), found by its stat text. */
const extraSet = (n: TreeNodeView | undefined) => !!n?.asc && n.stats.some((s) => /additional weapon set/i.test(s))
type Alloc = Map<number, Mode> // node -> which points paid for it (ascendancy nodes use 0)

interface View {
  cx: number
  cy: number
  s: number // world units per screen pixel
}

const ASC_RING = 1420 // radius of the centre circle holding the ascendancy (class starts sit at ~1470)

const RADIUS: Record<TreeNodeView['kind'], number> = {
  normal: 24,
  attribute: 22,
  notable: 40,
  keystone: 58,
  jewel: 36,
  classStart: 64,
  ascStart: 38
}

export default function TreeEditor() {
  const file = new URLSearchParams(location.search).get('file') ?? ''
  const [layout, setLayout] = useState<TreeLayout | null>(null)
  const [build, setBuild] = useState<BuildFile | null>(null)
  const [alloc, setAlloc] = useState<Alloc>(new Map())
  const [ascId, setAscId] = useState<string>('')
  const [mode, setMode] = useState<Mode>(0)
  const [dirty, setDirty] = useState(false)
  const [history, setHistory] = useState<{ alloc: Alloc; ascId: string }[]>([])
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [query, setQuery] = useState('')
  const [hover, setHover] = useState<{ h: number; x: number; y: number } | null>(null)
  const [view, setView] = useState<View>({ cx: 0, cy: 0, s: 12 })
  const [size, setSize] = useState({ w: 1200, h: 800 })
  const boxRef = useRef<HTMLDivElement>(null)
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const loaded = useRef<Alloc>(new Map()) // allocation as read from the file

  // ---- load ----
  useEffect(() => {
    window.poe.tree.layout().then((r) => (r.ok ? setLayout(r.data) : setMsg({ kind: 'error', text: r.error })))
  }, [])

  async function loadBuild() {
    try {
      setBuild(unwrap(await window.poe.builds.read(file)))
      setDirty(false)
      setHistory([])
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message })
    }
  }
  useEffect(() => {
    loadBuild()
    return window.poe.on('builds:changed', () => {
      if (!dirtyRef.current) loadBuild()
      else setMsg({ kind: 'info', text: 'The file changed on disk. Save to overwrite it, or Revert to load it.' })
    })
  }, [file])

  // ---- graph ----
  const g = useMemo(() => {
    if (!layout) return null
    const byHash = new Map(layout.nodes.map((n) => [n.h, n]))
    const byId = new Map(layout.nodes.map((n) => [n.id, n]))
    const adj = new Map<number, number[]>()
    for (const e of layout.edges) {
      adj.set(e.a, [...(adj.get(e.a) ?? []), e.b])
      adj.set(e.b, [...(adj.get(e.b) ?? []), e.a])
    }
    const classNames = [...new Set(layout.ascendancies.map((a) => a.className))]
    return { byHash, byId, adj, classNames }
  }, [layout])

  // Build -> allocation (whenever a build is loaded).
  useEffect(() => {
    if (!build || !g) return
    const a: Alloc = new Map()
    for (const p of build.passives ?? []) {
      const n = g.byId.get(p.id)
      if (!n) continue
      const ws = Number((p as { weapon_set?: unknown }).weapon_set)
      const m: Mode = ws === 1 || ws === 2 || ws === 3 ? (ws as Mode) : 0
      // Listed more than once with different points (e.g. regular and weapon set): regular wins.
      const prev = a.get(n.h)
      a.set(n.h, prev === undefined || prev === m ? m : 0)
    }
    loaded.current = new Map(a)
    setAlloc(a)
    setAscId(build.ascendancy ?? '')
  }, [build, g])

  const asc: TreeAscendancy | undefined = layout?.ascendancies.find((a) => a.id === ascId)
  const className = asc?.className ?? ''
  const root = layout?.classes.find((c) => c.name === className)?.root
  // Master at Arms with Manifold Master allocated: a third weapon set
  const hasThird = !!g && [...alloc.keys()].some((h) => extraSet(g.byHash.get(h)))
  useEffect(() => {
    if (!hasThird && mode === 3) setMode(0)
  }, [hasThird, mode])

  // Controller: the free cursor pushing against an edge of the map pans it that way (screen px).
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const pan = (e: Event) => {
      const { dx, dy } = (e as CustomEvent<{ dx: number; dy: number }>).detail
      setView((v) => ({ ...v, cx: v.cx + dx * v.s, cy: v.cy + dy * v.s }))
    }
    el.addEventListener('pad-pan', pan)
    return () => el.removeEventListener('pad-pan', pan)
  }, [layout])

  // Fit the main tree once the size and layout are known.
  const fitted = useRef(false)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [layout])
  useEffect(() => {
    if (!layout || fitted.current || size.w < 50) return
    fitted.current = true
    fitView()
  }, [layout, size])

  function fitView() {
    if (!layout) return
    const b = layout.bounds
    setView({ cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, s: Math.max((b.maxX - b.minX) / size.w, (b.maxY - b.minY) / size.h) * 1.05 })
  }

  // ---- allocation rules ----
  /** Which nodes can be walked for a node's tree, and where walking starts. */
  function scope(n: TreeNodeView, m: Mode, a: Alloc): { allowed: (h: number) => boolean; sources: number[] } | null {
    if (!g) return null
    if (n.asc) {
      if (!asc || n.asc !== asc.id) return null
      const sources = [asc.start, ...[...a.keys()].filter((h) => g.byHash.get(h)?.asc === asc.id)]
      return { allowed: (h) => g.byHash.get(h)?.asc === asc.id, sources }
    }
    if (root === undefined) return null
    const sources = [root, ...[...a].filter(([h, s]) => !g.byHash.get(h)?.asc && (s === 0 || s === m)).map(([h]) => h)]
    return { allowed: (h) => { const x = g.byHash.get(h); return !!x && !x.asc && (x.kind !== 'classStart' || h === root) }, sources }
  }

  /** Shortest path of new nodes needed to reach `target` (empty if impossible). */
  function pathTo(target: number, m: Mode, a: Alloc): number[] {
    const n = g?.byHash.get(target)
    if (!g || !n || a.has(target) || n.kind === 'classStart' || n.kind === 'ascStart') return []
    const sc = scope(n, m, a)
    if (!sc) return []
    const prev = new Map<number, number>()
    const seen = new Set(sc.sources)
    const queue = [...sc.sources]
    while (queue.length) {
      const cur = queue.shift()!
      if (cur === target) break
      for (const nb of g.adj.get(cur) ?? []) {
        if (seen.has(nb) || !sc.allowed(nb)) continue
        seen.add(nb)
        prev.set(nb, cur)
        queue.push(nb)
      }
    }
    if (!seen.has(target)) return []
    const path: number[] = []
    for (let cur: number | undefined = target; cur !== undefined && !sc.sources.includes(cur); cur = prev.get(cur)) path.push(cur)
    return path.reverse()
  }

  /** Drop nodes that lost their connection to the class start (or ascendancy start). */
  function prune(a: Alloc): Alloc {
    if (!g) return a
    const reach = (starts: number[], ok: (h: number) => boolean) => {
      const seen = new Set(starts)
      const q = [...starts]
      while (q.length) for (const nb of g.adj.get(q.shift()!) ?? []) if (!seen.has(nb) && ok(nb)) (seen.add(nb), q.push(nb))
      return seen
    }
    const out: Alloc = new Map()
    const main0 = root !== undefined ? reach([root], (h) => a.get(h) === 0 && !g.byHash.get(h)?.asc) : new Set<number>()
    const sets = ([1, 2, 3] as const).map((k) =>
      root !== undefined ? reach([root], (h) => (a.get(h) === 0 || a.get(h) === k) && !g.byHash.get(h)?.asc) : new Set<number>()
    )
    const ascReach = asc ? reach([asc.start], (h) => a.has(h) && g.byHash.get(h)?.asc === asc.id) : new Set<number>()
    const three = [...ascReach].some((h) => extraSet(g.byHash.get(h)))
    for (const [h, s] of a) {
      const n = g.byHash.get(h)
      if (!n) continue
      if (s === 3 && !three && !n.asc) continue // the third set went with its ascendancy node
      if (n.asc) {
        if (ascReach.has(h)) out.set(h, 0)
      } else if (s === 0 ? main0.has(h) : sets[s - 1].has(h)) out.set(h, s)
    }
    return out
  }

  function commit(next: Alloc, nextAsc = ascId) {
    setHistory((h) => [...h.slice(-99), { alloc, ascId }])
    setAlloc(next)
    setAscId(nextAsc)
    setDirty(true)
  }

  function clickNode(h: number) {
    if (!g) return
    const n = g.byHash.get(h)
    if (!n || n.kind === 'classStart' || n.kind === 'ascStart') return
    if (root === undefined) return setMsg({ kind: 'error', text: 'Pick a class and ascendancy first.' })
    if (alloc.has(h)) {
      const next = new Map(alloc)
      next.delete(h)
      return commit(prune(next))
    }
    const path = pathTo(h, n.asc ? 0 : mode, alloc)
    if (!path.length) return setMsg({ kind: 'error', text: n.asc ? "That node isn't in this build's ascendancy." : "Can't reach that node from your tree." })
    const next = new Map(alloc)
    for (const p of path) next.set(p, g.byHash.get(p)?.asc ? 0 : mode)
    commit(next)
  }

  function changeAscendancy(id: string) {
    const next = layout?.ascendancies.find((a) => a.id === id)
    if (!next) return
    const sameClass = next.className === className
    if (!sameClass && alloc.size && !confirm(`Switch to ${next.name}? A different class starts elsewhere on the tree, so all ${alloc.size} allocated passives will be cleared.`)) return
    // Keep the main tree when staying in the same class; ascendancy points never carry over.
    const kept: Alloc = new Map(sameClass ? [...alloc].filter(([h]) => !g?.byHash.get(h)?.asc) : [])
    commit(kept, id)
  }

  function undo() {
    const last = history[history.length - 1]
    if (!last) return
    setHistory((h) => h.slice(0, -1))
    setAlloc(last.alloc)
    setAscId(last.ascId)
    setDirty(true)
  }

  async function save() {
    if (!build || !g) return
    // Untouched nodes keep their entries exactly (notes, level ranges, duplicates, order).
    // Changed nodes get one entry with the new weapon set; new nodes go at the end.
    const passives: NonNullable<BuildFile['passives']> = []
    const placed = new Set<number>()
    for (const p of build.passives ?? []) {
      const n = g.byId.get(p.id)
      if (!n) {
        passives.push(p) // a node this tree version doesn't know: leave it alone
        continue
      }
      if (!alloc.has(n.h)) continue
      const s = alloc.get(n.h)!
      if (loaded.current.get(n.h) === s) {
        passives.push(p)
      } else if (!placed.has(n.h)) {
        const { weapon_set: _ws, ...rest } = p as { id: string; weapon_set?: unknown }
        passives.push(s ? { ...rest, weapon_set: s } : rest)
      }
      placed.add(n.h)
    }
    for (const [h, s] of alloc) {
      if (placed.has(h)) continue
      const n = g.byHash.get(h)!
      passives.push(s ? { id: n.id, weapon_set: s } : { id: n.id })
    }
    const r = await window.poe.builds.write(file, { ...build, ascendancy: ascId || build.ascendancy, passives })
    if (!r.ok) return setMsg({ kind: 'error', text: r.error })
    setDirty(false)
    setMsg({ kind: 'info', text: `Saved ${passives.length} passives to ${r.data.file}. Re-open the build in game to see it.` })
  }

  // ---- view: pan and zoom ----
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean; node: number } | null>(null)
  function toWorld(clientX: number, clientY: number) {
    const rect = boxRef.current!.getBoundingClientRect()
    return { x: view.cx + (clientX - rect.left - size.w / 2) * view.s, y: view.cy + (clientY - rect.top - size.h / 2) * view.s }
  }
  function onWheel(e: RWheelEvent) {
    const k = e.deltaY > 0 ? 1.18 : 1 / 1.18
    const p = toWorld(e.clientX, e.clientY)
    const s = Math.min(60, Math.max(0.6, view.s * k))
    setView({ s, cx: p.x - (p.x - view.cx) * (s / view.s), cy: p.y - (p.y - view.cy) * (s / view.s) })
  }
  /** Node under the pointer. Pointer capture retargets events to the canvas, so look it up by position. */
  function nodeAt(e: RPointerEvent): number {
    const own = Number((e.target as Element).getAttribute?.('data-h'))
    if (own) return own
    return Number(document.elementFromPoint(e.clientX, e.clientY)?.getAttribute('data-h')) || 0
  }
  function onPointerDown(e: RPointerEvent) {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, moved: false, node: nodeAt(e) }
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      /* pointer already gone */
    }
  }
  function onPointerMove(e: RPointerEvent) {
    const d = drag.current
    if (d) {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
      if (d.moved) {
        setView((v) => ({ ...v, cx: d.cx - dx * v.s, cy: d.cy - dy * v.s }))
        setHover(null)
        return
      }
    }
    const h = nodeAt(e)
    const rect = boxRef.current!.getBoundingClientRect()
    setHover(h ? { h, x: e.clientX - rect.left, y: e.clientY - rect.top } : null)
  }
  function onPointerUp(e: RPointerEvent) {
    const d = drag.current
    drag.current = null
    if (d && !d.moved) {
      const h = nodeAt(e) || d.node
      if (h) clickNode(h)
    }
  }
  function centerOn(h: number, s = Math.min(view.s, 2.2)) {
    const n = g?.byHash.get(h)
    if (n) setView({ cx: n.x, cy: n.y, s })
  }

  // ---- derived for drawing ----
  const preview = useMemo(() => (hover && g && !alloc.has(hover.h) ? pathTo(hover.h, g.byHash.get(hover.h)?.asc ? 0 : mode, alloc) : []), [hover?.h, alloc, mode, g, ascId])
  const previewSet = useMemo(() => new Set(preview), [preview])
  const q = query.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!g || q.length < 2) return [] as number[]
    return layout!.nodes
      .filter((n) => (!n.asc || n.asc === ascId) && [display(n).name, ...display(n).stats].some((t) => t.toLowerCase().includes(q)))
      .map((n) => n.h)
  }, [q, layout, ascId, className])
  const matchSet = useMemo(() => new Set(matches), [matches])
  const matchIdx = useRef(0)

  function display(n: TreeNodeView): { name: string; stats: string[] } {
    const o = n.options?.[asc?.name ?? ''] ?? n.options?.[className]
    return o ? { name: o.name, stats: o.stats } : { name: n.name, stats: n.stats }
  }

  const visible = (n: TreeNodeView) => !n.asc || n.asc === ascId
  const edgeD = useMemo(() => {
    if (!layout || !g) return { idle: '', on: ['', '', '', ''] }
    let idle = ''
    const on = ['', '', '', '']
    for (const e of layout.edges) {
      const a = g.byHash.get(e.a)!
      const b = g.byHash.get(e.b)!
      if (!visible(a) || !visible(b)) continue
      const seg = e.arc && e.arc.r ? `M${a.x.toFixed(0)} ${a.y.toFixed(0)}A${e.arc.r} ${e.arc.r} 0 0 ${e.arc.sweep} ${b.x.toFixed(0)} ${b.y.toFixed(0)}` : `M${a.x.toFixed(0)} ${a.y.toFixed(0)}L${b.x.toFixed(0)} ${b.y.toFixed(0)}`
      const aOn = alloc.has(e.a) || a.kind === 'classStart' || a.kind === 'ascStart'
      const bOn = alloc.has(e.b) || b.kind === 'classStart' || b.kind === 'ascStart'
      const startOk = (x: TreeNodeView) => x.kind !== 'classStart' || x.h === root
      if (aOn && bOn && startOk(a) && startOk(b) && (alloc.has(e.a) || alloc.has(e.b))) on[Math.max(alloc.get(e.a) ?? 0, alloc.get(e.b) ?? 0)] += seg
      else idle += seg
    }
    return { idle, on }
  }, [layout, g, alloc, ascId, root])

  const previewD = useMemo(() => {
    if (!g || !preview.length) return ''
    let d = ''
    const inPath = (h: number) => previewSet.has(h) || alloc.has(h) || h === root || h === asc?.start
    for (const e of layout!.edges) if ((previewSet.has(e.a) || previewSet.has(e.b)) && inPath(e.a) && inPath(e.b)) {
      const a = g.byHash.get(e.a)!
      const b = g.byHash.get(e.b)!
      d += e.arc && e.arc.r ? `M${a.x} ${a.y}A${e.arc.r} ${e.arc.r} 0 0 ${e.arc.sweep} ${b.x} ${b.y}` : `M${a.x} ${a.y}L${b.x} ${b.y}`
    }
    return d
  }, [preview, alloc, g])

  if (!layout || !g || !build)
    return (
      <div className="tree-app win">
        <header className="tree-bar">
          <div className="title-plate small">
            <span>Passive Tree</span>
          </div>
          <span className="grow" />
          <WinControls />
        </header>
        <div className="tree-loading">{msg ? <span className="bad">{msg.text}</span> : 'Loading the passive tree…'}</div>
      </div>
    )

  const counts = { main: 0, s1: 0, s2: 0, s3: 0, asc: 0 }
  for (const [h, s] of alloc) {
    if (g.byHash.get(h)?.asc) counts.asc++
    else if (s === 1) counts.s1++
    else if (s === 2) counts.s2++
    else if (s === 3) counts.s3++
    else counts.main++
  }
  const modes: Mode[] = hasThird ? [0, 1, 2, 3] : [0, 1, 2]
  const vb = `${view.cx - (size.w / 2) * view.s} ${view.cy - (size.h / 2) * view.s} ${size.w * view.s} ${size.h * view.s}`
  const labels = view.s < 3.2
  const hn = hover ? g.byHash.get(hover.h) : undefined
  const hd = hn ? display(hn) : null

  return (
    <div className="tree-app win">
      <header className="tree-bar">
        <div className="title-plate small">
          <span>Passive Tree</span>
        </div>
        <div className="tree-build">
          <select className="input" value={ascId} onChange={(e) => changeAscendancy(e.target.value)}>
            {!asc && <option value="">Pick an ascendancy…</option>}
            {g.classNames.map((c) => (
              <optgroup key={c} label={c}>
                {layout.ascendancies.filter((a) => a.className === c).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="tree-modes" title="Which points new nodes are paid with">
          {modes.map((m) => (
            <button key={m} className={`btn small ${mode === m ? 'primary' : ''} mode-${m}`} title={m === 0 ? 'Spend passive points' : `Spend weapon set ${m} points`} onClick={() => setMode(m)}>
              {m === 0 ? 'Points' : `Set ${m}`}
            </button>
          ))}
        </div>
        <span className="grow" />
        <input
          className="input tree-search"
          placeholder="Search nodes…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            matchIdx.current = 0
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches.length) centerOn(matches[matchIdx.current++ % matches.length])
          }}
        />
        {q.length >= 2 && <span className="muted small">{matches.length} found</span>}
        <span className="grow" />
        <button className="btn small" onClick={fitView} title="Show the whole tree">Fit</button>
        {asc && (
          <button className="btn small" title="Zoom to the ascendancy in the centre" onClick={() => setView({ cx: 0, cy: 0, s: (ASC_RING * 2.3) / Math.min(size.w, size.h) })}>
            {asc.name}
          </button>
        )}
        <button className="btn small" data-pad-action="undo" disabled={!history.length} onClick={undo}>Undo</button>
        <button className="btn small" data-pad-action="revert" disabled={!dirty} onClick={loadBuild}>Revert</button>
        <button className="btn small primary" data-pad-action="save" disabled={!dirty} onClick={save}>Save</button>
        <WinControls />
        <EditorMenu title="Passive Tree" />
      </header>

      <div className="tree-stats">
        <span>Passive points <b>{counts.main}</b></span>
        <span className="ws1">Weapon set 1 <b>{counts.s1}</b></span>
        <span className="ws2">Weapon set 2 <b>{counts.s2}</b></span>
        {(hasThird || counts.s3 > 0) && <span className="ws3">Weapon set 3 <b>{counts.s3}</b></span>}
        <span>Ascendancy <b>{counts.asc}</b>/8</span>
        <span className="muted">Tree {layout.version} · drag to pan, scroll to zoom, click to allocate or refund</span>
        {dirty && <span className="bad">Unsaved</span>}
        {msg && <span className={msg.kind === 'error' ? 'bad' : 'good'}>{msg.text}</span>}
      </div>

      <div
        ref={boxRef}
        data-pad-pan
        className="tree-canvas"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
      >
        <svg width={size.w} height={size.h} viewBox={vb}>
          {/* The chosen ascendancy sits in the centre circle, as in game. */}
          <circle className="af-fill" cx={0} cy={0} r={ASC_RING} />
          <circle className="af-ring" cx={0} cy={0} r={ASC_RING} />
          <circle className="af-ring inner" cx={0} cy={0} r={ASC_RING - 46} />
          <path className="te idle" d={edgeD.idle} />
          <path className="te on0" d={edgeD.on[0]} />
          <path className="te on1" d={edgeD.on[1]} />
          <path className="te on2" d={edgeD.on[2]} />
          <path className="te on3" d={edgeD.on[3]} />
          {previewD && <path className="te preview" d={previewD} />}
          {layout.nodes.map((n) => {
            if (!visible(n)) return null
            const r = RADIUS[n.kind]
            const s = alloc.get(n.h)
            const on = s !== undefined || n.h === root || (asc && n.h === asc.start)
            const cls = `tn k-${n.kind} ${on ? `on ws${s ?? 0}` : ''} ${previewSet.has(n.h) ? 'pv' : ''} ${matchSet.has(n.h) ? 'hit' : ''} ${n.kind === 'classStart' && n.h !== root ? 'other' : ''}`
            return n.kind === 'jewel' ? (
              <rect key={n.h} data-h={n.h} className={cls} x={n.x - r * 0.7} y={n.y - r * 0.7} width={r * 1.4} height={r * 1.4} transform={`rotate(45 ${n.x} ${n.y})`} />
            ) : (
              <circle key={n.h} data-h={n.h} className={cls} cx={n.x} cy={n.y} r={r} />
            )
          })}
          {labels &&
            layout.nodes.map((n) =>
              visible(n) && (n.kind === 'notable' || n.kind === 'keystone' || n.kind === 'ascStart') ? (
                <text key={`t${n.h}`} className={`tl ${alloc.has(n.h) ? 'on' : ''}`} x={n.x} y={n.y + RADIUS[n.kind] + 34} fontSize={30}>
                  {display(n).name}
                </text>
              ) : null
            )}
        </svg>

        {hn && hd && hover && (
          <div className="tree-tip" style={{ left: Math.min(hover.x + 18, size.w - 330), top: Math.min(hover.y + 18, size.h - 160) }}>
            <div className={`tip-name k-${hn.kind}`}>{hd.name}</div>
            {hd.stats.map((s, i) => (
              <div key={i} className="tip-stat">{s}</div>
            ))}
            <div className="tip-foot">
              {hn.kind === 'classStart' || hn.kind === 'ascStart'
                ? 'Starting point'
                : alloc.has(hn.h)
                  ? `Allocated${alloc.get(hn.h) ? ` with weapon set ${alloc.get(hn.h)} points` : ''} · click to refund`
                  : preview.length
                    ? `Click to allocate: ${preview.length} point${preview.length === 1 ? '' : 's'}${mode && !hn.asc ? ` (weapon set ${mode})` : ''}`
                    : hn.asc && hn.asc !== ascId
                      ? 'Another ascendancy'
                      : 'Not reachable from your tree'}
            </div>
          </div>
        )}
      </div>

      <footer className="tree-foot">
        <span className="item-name">{build.name}</span>
      </footer>
    </div>
  )
}
