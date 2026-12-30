// Visual passive tree editor for one .build file (opened in its own window: ?view=tree&file=…),
// drawn with the game's own art (tree/art.ts). Click a node to allocate it along the shortest path
// from what you have; click an allocated node to refund it and anything that loses its connection.
// Weapon-set modes mark nodes with the .build "weapon_set" field. Attribute passives ask for
// Strength, Dexterity or Intelligence as in game; the game's file has no place for that choice, so
// it is kept beside the build. Saves back to the same file, keeping notes on kept nodes.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from 'react'
import WinControls from '../components/WinControls'
import EditorMenu from '../components/EditorMenu'
import GameSelect from '../components/GameSelect'
import { unwrap } from '../lib'
import PadHints from '../components/PadHints'
import { isKey, useKeys } from '../binds'
import { padFocus, padResume, usePadConnected, usePadSwap } from '../pad'
import { drawScene, sizeOf } from '../tree/art'
import { TreeGl } from '../tree/gl'
import { NotableIcon, NumberFinder, TimelessList } from '../components/Timeless'
import attrMore from '../assets/game/tree/attr-more.png'
import attrStr from '../assets/game/tree/attr-strength.png'
import attrDex from '../assets/game/tree/attr-dexterity.png'
import attrInt from '../assets/game/tree/attr-intelligence.png'
import { change, jewelArt, near, place as placed, widerBy, type Placed } from '../tree/jewels'
import { grantedSockets, isSocket, itemHead, jewelNumber, misfit, voicesOf } from '../../../shared/jewels'
import { fixKey, known, TIMELESS, turns, withNumber, type Faction, type TimelessFixes } from '../../../shared/timeless'
import type { BuildFile, BuildJewels, JewelInfo, TreeAscendancy, TreeLayout, TreeNodeView } from '../../../shared/types'

type Mode = 0 | 1 | 2 | 3 // 0 = regular points, 1-3 = weapon set points (set 3 needs an ascendancy node such as Manifold Master)
/** An ascendancy node that grants a third weapon set (Master at Arms' Manifold Master), found by its stat text. */
const extraSet = (n: TreeNodeView | undefined) => !!n?.asc && n.stats.some((s) => /additional weapon set/i.test(s))
type Attrs = Map<number, string> // attribute node -> what it grants ("Dexterity")
type Socks = Map<number, string> // socket -> the jewel in it ("Jewel 1")
type Alloc = Map<number, Mode> // node -> which points paid for it (ascendancy nodes use 0)

interface View {
  cx: number
  cy: number
  s: number // world units per screen pixel
}

const ASC_RING = 1420 // radius of the centre circle holding the ascendancy (class starts sit at ~1470)
const BASIC = ['Strength', 'Dexterity', 'Intelligence'] as const
const ATTR_ICON: Record<string, string> = { Strength: attrStr, Dexterity: attrDex, Intelligence: attrInt }
const CLASS_ICON = import.meta.glob('../assets/game/tree/classicon/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
// Classes in the colours of the attributes they start with: Strength red, Dexterity green, Intelligence blue.
const [STR, DEX, INT] = ['#d8301c', '#3fbf2a', '#2f6cff']
const CLASS_COLORS: Record<string, [string, string]> = {
  Warrior: [STR, STR], Marauder: [STR, STR],
  Ranger: [DEX, DEX], Huntress: [DEX, DEX],
  Witch: [INT, INT], Sorceress: [INT, INT],
  Duelist: [STR, DEX], Mercenary: [STR, DEX],
  Shadow: [DEX, INT], Monk: [DEX, INT],
  Druid: [STR, INT], Templar: [STR, INT]
}
const HEAD: Record<TreeNodeView['kind'], string> = { normal: 'normal', attribute: 'normal', notable: 'notable', keystone: 'keystone', jewel: 'jewel', classStart: 'normal', ascStart: 'ascendancy' }

/** The panels over the map take their own clicks: the map underneath neither drags, zooms nor allocates. */
const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
const HOLD = { onPointerDown: stop, onPointerMove: stop, onPointerUp: stop, onWheel: stop, onContextMenu: stop }

/** The game's own Passive Skills title: hangs from the top of the map and moves the window. */
const Title = () => (
  <header className="tree-title">
    <span>Passive Skills</span>
    <WinControls />
  </header>
)
/** Screen height the title and its buttons take from the map. */
const TITLE_H = 96

/** How far past the tree's edge the view may go, as a part of the tree's size. */
const PADDING = 0.15
type Size = { w: number; h: number }
/** Tree units per pixel at which the tree and its padding just fill the window: the furthest zoom out. */
const farthest = (b: TreeLayout['bounds'], z: Size) =>
  Math.max((b.maxX - b.minX) / z.w, (b.maxY - b.minY) / Math.max(200, z.h - TITLE_H)) * (1 + PADDING * 2)
/** How far out the furthest passive is, against an ellipse that just fits the tree's bounds (a little over 1). */
const roundness = ({ nodes, bounds: b }: TreeLayout) =>
  Math.max(1, ...nodes.filter((n) => !n.asc).map((n) => Math.hypot((2 * n.x - b.minX - b.maxX) / (b.maxX - b.minX), (2 * n.y - b.minY - b.maxY) / (b.maxY - b.minY))))
/** Keeps a view on the tree. The tree is round, so its middle stays within an ellipse; close in, where the
 *  padding would be more than a screen of nothing, it stops while part of the tree still shows. */
function keepOnTree(v: View, { b, z, round }: { b: TreeLayout['bounds']; z: Size; round: number }): View {
  const axis = (min: number, max: number, px: number, title: number) => {
    const past = Math.min((max - min) * PADDING, px * 0.35 * v.s)
    const lo = min - past + (px / 2 - title) * v.s
    const hi = max + past - (px / 2) * v.s
    return { mid: (lo + hi) / 2, r: Math.max(0, (hi - lo) / 2) }
  }
  const x = axis(b.minX, b.maxX, z.w, 0)
  const y = axis(b.minY, b.maxY, z.h, TITLE_H)
  const within = (n: number) => Math.max(-1, Math.min(1, n))
  const dx = x.r ? (v.cx - x.mid) / x.r : 0
  const dy = y.r ? (v.cy - y.mid) / y.r : 0
  const k = 1 / Math.max(1, Math.hypot(dx, dy) / round)
  return { s: v.s, cx: x.mid + within(dx * k) * x.r, cy: y.mid + within(dy * k) * y.r }
}

export default function TreeEditor() {
  const file = new URLSearchParams(location.search).get('file') ?? ''
  const [layout, setLayout] = useState<TreeLayout | null>(null)
  const [build, setBuild] = useState<BuildFile | null>(null)
  const [alloc, setAlloc] = useState<Alloc>(new Map())
  const [ascId, setAscId] = useState<string>('')
  const [mode, setMode] = useState<Mode>(0)
  const [attrs, setAttrs] = useState<Attrs>(new Map())
  /** What attribute passives on the way to something else grant: the last one picked. */
  const [travel, setTravel] = useState<string>(() => localStorage.getItem('tree.attribute') ?? 'Strength')
  useEffect(() => localStorage.setItem('tree.attribute', travel), [travel])
  const [asking, setAsking] = useState(0) // attribute node or jewel socket whose choices are open
  const [socks, setSocks] = useState<Socks>(new Map())
  /** The build's jewels, made in its gear section: slot -> text, and what each one is. */
  const [jewels, setJewels] = useState<{ slot: string; text: string; info: JewelInfo | null }[]>([])
  const [gear, setGear] = useState<string[]>([])
  const padOn = usePadConnected()
  const padSwap = usePadSwap()
  const keys = useKeys()
  const [dirty, setDirty] = useState(false)
  const [history, setHistory] = useState<{ alloc: Alloc; ascId: string; attrs: Attrs; socks: Socks }[]>([])
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [query, setQuery] = useState('')
  const [hover, setHover] = useState<{ h: number; x: number; y: number } | null>(null)
  const [view, setRawView] = useState<View>({ cx: 0, cy: 0, s: 12 })
  // Every move goes through here, so the view can't leave the tree.
  const area = useRef<{ b: TreeLayout['bounds']; z: Size; round: number } | null>(null)
  const setView = (next: View | ((v: View) => View)) =>
    setRawView((v) => {
      const n = typeof next === 'function' ? next(v) : next
      return area.current ? keepOnTree(n, area.current) : n
    })
  const clampZoom = (s: number) => Math.max(0.75, Math.min(s, area.current ? farthest(area.current.b, area.current.z) : 60))
  const [size, setSize] = useState({ w: 0, h: 0 }) // 0 until measured
  const boxRef = useRef<HTMLDivElement>(null)
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const savedAttrs = useRef<Record<string, string>>({})
  const savedSocks = useRef<Record<string, string>>({})
  const loaded = useRef<Alloc>(new Map()) // allocation as read from the file

  // ---- load ----
  useEffect(() => {
    window.poe.tree.layout().then((r) => (r.ok ? setLayout(r.data) : setMsg({ kind: 'error', text: r.error })))
  }, [])

  // ---- timeless jewels ----
  const [fixes, setFixes] = useState<TimelessFixes>({})
  const [finding, setFinding] = useState(0) // the socket a number is being looked for
  const [trying, setTrying] = useState<{ by: Faction; number: number } | null>(null) // shown on the tree instead of what is in that socket
  const [kinds, setKinds] = useState<Partial<Record<Faction, JewelInfo>>>({}) // one of each kind, read by the engine
  useEffect(() => {
    const load = () => void window.poe.tree.fixes().then((r) => r.ok && setFixes(r.data))
    load()
    return window.poe.on('timeless:changed', load)
  }, [])
  useEffect(() => {
    if (!finding) setTrying(null)
    if (!finding || kinds.kalguur) return
    const all = Object.keys(TIMELESS) as Faction[]
    void window.poe.tree.jewelInfo(all.map((by) => TIMELESS[by].text(TIMELESS[by].min, TIMELESS[by].who[0]))).then((r) => {
      if (r.ok) setKinds(Object.fromEntries(all.flatMap((by, i) => (r.data[i] ? [[by, r.data[i]!]] : []))))
      else setMsg({ kind: 'error', text: r.error })
    })
  }, [finding])

  const listed = useRef(0)
  const [reading, setReading] = useState(false)
  async function listJewels(r: BuildJewels) {
    const id = ++listed.current
    setGear(r.gear)
    setJewels((old) => r.items.map((j) => ({ ...j, info: old.find((o) => o.text === j.text)?.info ?? null })))
    setReading(r.items.length > 0)
    if (!r.items.length) return
    const about = await window.poe.tree.jewelInfo(r.items.map((j) => j.text))
    if (id !== listed.current) return // a newer list came meanwhile
    setReading(false)
    if (about.ok) setJewels(r.items.map((j, i) => ({ ...j, info: about.data[i] })))
    else setMsg({ kind: 'error', text: `The jewels could not be read: ${about.error}` })
  }
  // made, changed or removed in the gear section
  useEffect(
    () =>
      window.poe.on('sim:changed', (p) => {
        if ((p as { file: string }).file === file) window.poe.tree.jewels(file).then((r) => r.ok && void listJewels(r.data))
      }),
    [file]
  )

  async function loadBuild() {
    try {
      const own = unwrap(await window.poe.tree.jewels(file))
      savedSocks.current = own.sockets
      void listJewels(own)
      const chosen = unwrap(await window.poe.tree.attributes(file))
      savedAttrs.current = chosen
      setBuild(unwrap(await window.poe.builds.read(file)))
      setAsking(0)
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

  // ---- jewels ----
  const infoOf = useMemo(() => new Map(jewels.flatMap((j): [string, JewelInfo][] => (j.info ? [[j.slot, j.info]] : []))), [jewels])
  /** Until the jewels in the sockets are read (the engine takes a few seconds to start), a change could drop
   *  passives that only a jewel keeps: true, with a word about it, while that is so. */
  function wait(): boolean {
    if (!reading || ![...socks.values()].some((slot) => jewels.some((j) => j.slot === slot && !j.info))) return false
    setMsg({ kind: 'info', text: 'Reading the socketed jewels, one moment…' })
    return true
  }
  /** Sockets opened by a jewel (Voices) or an item. */
  function granted(a: Alloc, k: Socks): Set<number> {
    if (!layout || !g) return new Set()
    const voices = Math.max(0, ...[...k].filter(([h]) => a.has(h)).map(([, slot]) => voicesOf(infoOf.get(slot))))
    return new Set(grantedSockets(layout.nodes, voices, gear).map((n) => n.h))
  }
  const opened = useMemo(() => granted(alloc, socks), [alloc, socks, infoOf, gear, layout, g])
  /** The jewels at work: in a socket the build has. */
  const inPlace = (a: Alloc, k: Socks): Placed[] => {
    if (!g) return []
    const open = granted(a, k)
    const wider = Math.max(0, ...[...a.keys()].map((h) => widerBy(g.byHash.get(h))))
    return [...k].flatMap(([h, slot]) => {
      const n = g.byHash.get(h)
      const info = infoOf.get(slot)
      return n && info && (a.has(h) || open.has(h)) ? [placed(n, slot, info, wider, layout!.nodes, fixes)] : []
    })
  }
  const working = useMemo(() => inPlace(alloc, socks), [alloc, socks, infoOf, gear, layout, g, fixes])
  const timelessAt = useMemo(() => working.find((p) => p.timeless), [working])
  /** As the tree shows them: with the number being tried in the socket it is tried for. */
  const seen = useMemo(() => {
    const node = finding ? g?.byHash.get(finding) : undefined
    const like = trying && kinds[trying.by]
    if (!node || !like) return working
    const kind = TIMELESS[trying.by]
    const info = { ...like, lines: like.lines.map((l) => withNumber(l, trying.number, kind.who[0])) }
    return [...working.filter((p) => p.node.h !== finding && !p.info.conquered), placed(node, '', info, 0, layout!.nodes, fixes)]
  }, [working, finding, trying, kinds, fixes, g, layout])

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
    setSocks(new Map(Object.entries(savedSocks.current).flatMap(([id, slot]): [number, string][] => (g.byId.has(id) ? [[g.byId.get(id)!.h, slot]] : []))))
    const known = new Set(layout!.attributes.map((x) => x.name))
    setAttrs(new Map([...a.keys()].flatMap((h): [number, string][] => {
      const n = g.byHash.get(h)!
      const v = n.kind === 'attribute' ? savedAttrs.current[n.id] : undefined
      return v && known.has(v) ? [[h, v]] : []
    })))
  }, [build, g])

  const asc: TreeAscendancy | undefined = layout?.ascendancies.find((a) => a.id === ascId)
  const className = asc?.className ?? ''
  const root = layout?.classes.find((c) => c.name === className)?.root
  // Master at Arms with Manifold Master allocated: a third weapon set
  const hasThird = !!g && [...alloc.keys()].some((h) => extraSet(g.byHash.get(h)))
  useEffect(() => {
    if (!hasThird && mode === 3) setMode(0)
  }, [hasThird, mode])

  // The map exists only once both the tree and the build are read, in whichever order they come.
  const shown = Boolean(layout && build)

  // Controller: the free cursor pushing against an edge of the map pans it that way (screen px).
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const pan = (e: Event) => {
      const { dx, dy } = (e as CustomEvent<{ dx: number; dy: number }>).detail
      setView((v) => ({ ...v, cx: v.cx + dx * v.s, cy: v.cy + dy * v.s }))
    }
    // right stick: zoom about the cursor, a little every frame
    const zoom = (e: Event) => {
      const { k, x, y } = (e as CustomEvent<{ k: number; x: number; y: number }>).detail
      const r = el.getBoundingClientRect()
      const [dx, dy] = [x - r.left - r.width / 2, y - r.top - r.height / 2]
      setAsking(0)
      setView((v) => {
        const s = clampZoom(v.s * k)
        return { s, cx: v.cx + dx * (v.s - s), cy: v.cy + dy * (v.s - s) }
      })
    }
    el.addEventListener('pad-pan', pan)
    el.addEventListener('pad-zoom', zoom)
    return () => {
      el.removeEventListener('pad-pan', pan)
      el.removeEventListener('pad-zoom', zoom)
    }
  }, [shown])

  // Fit the main tree once the size and layout are known.
  const fitted = useRef(false)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [shown])
  useEffect(() => {
    if (!layout || size.w < 50) return
    area.current = { b: layout.bounds, z: size, round: area.current?.round ?? roundness(layout) }
    if (fitted.current) return setView((v) => ({ ...v, s: clampZoom(v.s) })) // the window changed size
    fitted.current = true
    fitView()
  }, [layout, size])

  function fitView() {
    if (!layout) return
    const b = layout.bounds
    const s = Math.max((b.maxX - b.minX) / size.w, (b.maxY - b.minY) / Math.max(200, size.h - TITLE_H)) * 1.03
    setView({ cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2 - (TITLE_H / 2) * s, s })
  }

  const optionOf = (n: TreeNodeView) => n.options?.[asc?.name ?? ''] ?? n.options?.[className]
  /** On the tree now: the chosen ascendancy's nodes, and hidden passives only once they are unlocked. */
  const visible = (n: TreeNodeView) => (!n.asc || n.asc === ascId) && (!n.needs || alloc.has(n.h) || n.needs.every((h) => alloc.has(h))) && (!n.granted || opened.has(n.h))

  // ---- allocation rules ----
  /** What a walk from the class start gets to with regular points, and one weapon set's. Ascendancy passives
   *  open other starting points (Pathfinder's Path of the Sorceress), and so do jewels on the way (Split
   *  Personality); some jewels open passives that need no connection (Controlled Metamorphosis). */
  function connected(m: Mode, a: Alloc, k: Socks): { on: Set<number>; roots: number[]; free: Placed[] } {
    const startOf = (name?: string) => name && layout?.classes.find((c) => c.name === name)?.root
    const opens = [...a.keys()].flatMap((h) => startOf(g?.byHash.get(h)?.start) || [])
    const roots = root === undefined ? [] : [...new Set([root, ...opens])]
    const on = new Set(roots)
    if (!g || !layout) return { on, roots, free: [] }
    const jewelsIn = inPlace(a, k)
    let free: Placed[] = []
    const q = [...roots]
    for (;;) {
      while (q.length)
        for (const nb of g.adj.get(q.shift()!) ?? []) {
          const s = a.get(nb)
          if (!on.has(nb) && (s === 0 || (s !== undefined && s === m)) && !g.byHash.get(nb)?.asc) (on.add(nb), q.push(nb))
        }
      const live = jewelsIn.filter((p) => on.has(p.node.h))
      free = live.filter((p) => p.info.free)
      for (const p of live) {
        const r = startOf(p.info.start)
        if (r && !on.has(r)) (on.add(r), roots.push(r), q.push(r))
      }
      if (!q.length) return { on, roots, free }
    }
  }
  /** Which nodes can be walked for a node's tree, and where walking starts. */
  function scope(n: TreeNodeView, m: Mode, a: Alloc): { allowed: (h: number) => boolean; sources: number[]; free?: boolean } | null {
    if (!g) return null
    if (n.asc) {
      if (!asc || n.asc !== asc.id) return null
      const sources = [asc.start, ...[...a.keys()].filter((h) => g.byHash.get(h)?.asc === asc.id)]
      return { allowed: (h) => g.byHash.get(h)?.asc === asc.id, sources }
    }
    if (root === undefined) return null
    const c = connected(m, a, socks)
    const free = c.free.some((p) => near(p, n))
    const sources = [...c.on]
    return { allowed: (h) => { const x = g.byHash.get(h); return !!x && !x.asc && visible(x) && (x.kind !== 'classStart' || c.roots.includes(h)) }, sources, free }
  }

  /** Shortest path of new nodes needed to reach `target` (empty if impossible). */
  function pathTo(target: number, m: Mode, a: Alloc): number[] {
    const n = g?.byHash.get(target)
    if (!g || !n || a.has(target) || n.granted !== undefined || n.kind === 'classStart' || n.kind === 'ascStart') return []
    const sc = scope(n, m, a)
    if (!sc) return []
    if (sc.free) return [target] // needs no way to it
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
  function prune(a: Alloc, k: Socks = socks): Alloc {
    if (!g) return a
    const reach = (starts: number[], ok: (h: number) => boolean) => {
      const seen = new Set(starts)
      const q = [...starts]
      while (q.length) for (const nb of g.adj.get(q.shift()!) ?? []) if (!seen.has(nb) && ok(nb)) (seen.add(nb), q.push(nb))
      return seen
    }
    const out: Alloc = new Map()
    const ascReach = asc ? reach([asc.start], (h) => a.has(h) && g.byHash.get(h)?.asc === asc.id) : new Set<number>()
    // a starting point goes with the ascendancy passive that opened it
    const kept: Alloc = new Map([...a].filter(([h]) => !g.byHash.get(h)?.asc || ascReach.has(h)))
    const ways = ([0, 1, 2, 3] as const).map((m) => connected(m, kept, k))
    const three = [...ascReach].some((h) => extraSet(g.byHash.get(h)))
    for (const [h, s] of a) {
      const n = g.byHash.get(h)
      if (!n) continue
      if (s === 3 && !three && !n.asc) continue // the third set went with its ascendancy node
      if (n.asc) {
        if (ascReach.has(h)) out.set(h, 0)
      } else if (ways[s].on.has(h) || ways[s].free.some((p) => near(p, n))) out.set(h, s)
    }
    return out
  }

  /** Of some passives only one can be had (Path of the Sorceress or of the Warrior): what the way to another one replaces. */
  const replaced = (path: number[], a: Alloc): number[] => {
    const at = new Set(path.flatMap((h) => g?.byHash.get(h)?.choice ?? []))
    return at.size ? [...a.keys()].filter((h) => !path.includes(h) && at.has(g!.byHash.get(h)?.choice ?? 0)) : []
  }

  /** Attribute choices you can make now (Pathfinder's three extra ones need their notable). */
  const choices = (a: Alloc) => (layout?.attributes ?? []).filter((x) => !x.needs?.length || x.needs.some((h) => a.has(h)))

  function commit(next: Alloc, nextAsc = ascId, nextAttrs = attrs, nextSocks = socks) {
    const can = new Set(choices(next).map((x) => x.name))
    const basic = BASIC.includes(travel as (typeof BASIC)[number]) ? travel : 'Strength'
    if (!can.has(travel)) setTravel(basic)
    setHistory((h) => [...h.slice(-99), { alloc, ascId, attrs, socks }])
    setAttrs(new Map([...nextAttrs].filter(([h]) => next.has(h)).map(([h, v]) => [h, can.has(v) ? v : basic])))
    const open = granted(next, nextSocks)
    setSocks(new Map([...nextSocks].filter(([h]) => next.has(h) || open.has(h))))
    setAsking(0)
    setAlloc(next)
    setAscId(nextAsc)
    setDirty(true)
  }

  function clickNode(h: number) {
    if (!g || wait()) return
    const n = g.byHash.get(h)
    if (!n || n.kind === 'classStart' || n.kind === 'ascStart') return
    if (root === undefined) return setMsg({ kind: 'error', text: 'Pick a class and ascendancy first.' })
    if (asking === h && n.kind === 'notable' && !isSocket(n)) return setAsking(0)
    // an attribute passive opens its choices; clicking it again refunds it
    if (n.kind === 'attribute' && asking !== h && (alloc.has(h) || pathTo(h, mode, alloc).length)) return setAsking(h)
    // a jewel socket opens the build's jewels
    if (isSocket(n) && (alloc.has(h) || opened.has(h))) return setAsking(asking === h ? 0 : h)
    if (alloc.has(h)) return refund(h)
    if (asking === h) return setAsking(0)
    const path = pathTo(h, n.asc ? 0 : mode, alloc)
    if (!path.length) return setMsg({ kind: 'error', text: n.asc ? "That node isn't in this build's ascendancy." : "Can't reach that node from your tree." })
    const next = new Map(alloc)
    const out = replaced(path, alloc)
    for (const o of out) next.delete(o)
    for (const p of path) next.set(p, g.byHash.get(p)?.asc ? 0 : mode)
    commit(out.length ? prune(next) : next, ascId, withAttrs(path, travel))
    if (isSocket(n)) setAsking(h)
  }

  /** Put a jewel in a socket ('' empties it). It leaves the socket it was in. */
  function pickJewel(h: number, slot: string) {
    if ((socks.get(h) ?? '') === slot) return setAsking(0)
    const next: Socks = new Map([...socks].filter(([o, s]) => o !== h && s !== slot))
    if (slot) next.set(h, slot)
    commit(prune(alloc, next), ascId, attrs, next)
  }
  /** Why a jewel can't go in this socket now. */
  function blocked(n: TreeNodeView, slot: string, j: JewelInfo): string | undefined {
    const bad = misfit(n, j)
    if (bad || !j.limit) return bad
    const others = working.filter((p) => p.node.h !== n.h && p.slot !== slot && p.info.name === j.name).length
    return others >= j.limit ? `limited to ${j.limit}` : undefined
  }

  const isAttr = (h: number) => g?.byHash.get(h)?.kind === 'attribute'
  const withAttrs = (path: number[], v: string): Attrs => new Map([...attrs, ...path.filter(isAttr).map((h): [number, string] => [h, v])])

  function refund(h: number) {
    if (!alloc.has(h) || wait()) return
    const next = new Map(alloc)
    next.delete(h)
    const left: Socks = new Map([...socks].filter(([o]) => o !== h))
    commit(prune(next, left), ascId, attrs, left)
  }

  /** An attribute picked from a passive's choices: changes it, or allocates the way to it. */
  function pickAttr(h: number, v: string) {
    if (wait()) return
    const path = alloc.has(h) ? [h] : pathTo(h, mode, alloc)
    const next = new Map(alloc)
    if (!alloc.has(h)) for (const p of path) next.set(p, mode)
    setTravel(v)
    if (alloc.has(h) && attrs.get(h) === v) return setAsking(0)
    commit(next, ascId, withAttrs(path, v))
  }
  const unset = [...alloc.keys()].filter((h) => isAttr(h) && !attrs.has(h))

  function changeAscendancy(id: string) {
    const next = layout?.ascendancies.find((a) => a.id === id)
    if (!next || wait()) return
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
    setAttrs(last.attrs)
    setSocks(last.socks)
    setAsking(0)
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
    const chosen = Object.fromEntries([...attrs].map(([h, v]) => [g.byHash.get(h)!.id, v]))
    const r = await window.poe.tree.save(file, { ...build, ascendancy: ascId || build.ascendancy, passives }, chosen, socketed())
    if (!r.ok) return setMsg({ kind: 'error', text: r.error })
    setDirty(false)
    setMsg({ kind: 'info', text: `Saved ${passives.length} passives to ${r.data.file}. Re-open the build in game to see it.` })
  }

  const socketed = () => Object.fromEntries([...socks].filter(([h]) => g!.byHash.has(h)).map(([h, slot]) => [g!.byHash.get(h)!.id, slot]))

  // The simulator counts unsaved changes as they are made (the build file is only written by Save).
  useEffect(() => {
    if (!g) return
    if (!dirty) return void window.poe.tree.draft(file, null)
    const t = setTimeout(() => {
      const id = (h: number) => g.byHash.get(h)!.id
      void window.poe.tree.draft(file, {
        ascendancy: ascId,
        passives: [...alloc].map(([h, s]) => (s ? { id: id(h), weapon_set: s } : { id: id(h) })),
        attributes: Object.fromEntries([...attrs].map(([h, v]) => [id(h), v])),
        sockets: socketed()
      })
    }, 200)
    return () => clearTimeout(t)
  }, [g, dirty, alloc, attrs, socks, ascId])

  // ---- view: pan and zoom ----
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean; node: number } | null>(null)
  function toWorld(clientX: number, clientY: number) {
    const rect = boxRef.current!.getBoundingClientRect()
    return { x: view.cx + (clientX - rect.left - size.w / 2) * view.s, y: view.cy + (clientY - rect.top - size.h / 2) * view.s }
  }
  function onWheel(e: RWheelEvent) {
    const k = e.deltaY > 0 ? 1.18 : 1 / 1.18
    const p = toWorld(e.clientX, e.clientY)
    const s = clampZoom(view.s * k)
    setAsking(0)
    setView({ s, cx: p.x - (p.x - view.cx) * (s / view.s), cy: p.y - (p.y - view.cy) * (s / view.s) })
  }
  /** Node under the pointer: the nearest one whose frame it is in (a little more when zoomed out). */
  function nodeAt(e: { clientX: number; clientY: number }): number {
    if (!layout) return 0
    const p = toWorld(e.clientX, e.clientY)
    let best = 0
    let d = Infinity
    for (const n of layout.nodes) {
      if (!visible(n) || n.kind === 'classStart') continue
      const k = Math.hypot(n.x - p.x, n.y - p.y)
      if (k < d && k < Math.max(sizeOf(n).frame * 0.95, 6 * view.s)) [best, d] = [n.h, k]
    }
    return best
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
        setAsking(0)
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
      else setAsking(0)
    }
  }
  function centerOn(h: number, s = Math.min(view.s, 2.2)) {
    const n = g?.byHash.get(h)
    if (n) setView({ cx: n.x, cy: n.y, s })
  }

  // ---- derived for drawing ----
  const preview = useMemo(() => (hover && g && !alloc.has(hover.h) ? pathTo(hover.h, g.byHash.get(hover.h)?.asc ? 0 : mode, alloc) : []), [hover?.h, alloc, mode, g, ascId, socks, infoOf])
  const previewSet = useMemo(() => new Set(preview), [preview])
  /** Passives that jewels in range change, whether you have them yet or not. */
  const changed = useMemo(() => {
    const out = new Map<number, NonNullable<ReturnType<typeof change>>>()
    if (layout && seen.some((p) => p.radius))
      for (const n of layout.nodes) {
        const c = visible(n) && change(n, display(n), seen)
        if (c) out.set(n.h, c)
      }
    return out
  }, [layout, seen, attrs, ascId])
  const q = query.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!g || q.length < 2) return [] as number[]
    return layout!.nodes
      .filter((n) => (!n.asc || n.asc === ascId) && [display(n).name, ...display(n).stats, ...(changed.get(n.h)?.lines ?? []).map((l) => l.text)].some((t) => t.toLowerCase().includes(q)))
      .map((n) => n.h)
  }, [q, layout, ascId, className, changed])
  const matchSet = useMemo(() => new Set(matches), [matches])
  const matchIdx = useRef(0)

  function display(n: TreeNodeView): { name: string; stats: string[] } {
    const v = attrs.get(n.h)
    const o = v ? layout?.attributes.find((a) => a.name === v) : optionOf(n)
    return o ? { name: o.name, stats: o.stats } : { name: n.name, stats: n.stats }
  }

  // ---- the picture ----
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gl = useRef<TreeGl | null>(null)
  const [pictures, setPictures] = useState(0) // counts loaded images (and a restored graphics card)
  const ready = Boolean(layout && g && build)
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const start = () => {
      try {
        gl.current = new TreeGl(c, () => setPictures((n) => n + 1), (text) => setMsg({ kind: 'error', text }))
        setPictures((n) => n + 1)
      } catch (e) {
        setMsg({ kind: 'error', text: (e as Error).message })
      }
    }
    const lost = (e: Event) => {
      e.preventDefault()
      gl.current = null
    }
    start()
    c.addEventListener('webglcontextlost', lost)
    c.addEventListener('webglcontextrestored', start)
    return () => {
      c.removeEventListener('webglcontextlost', lost)
      c.removeEventListener('webglcontextrestored', start)
      gl.current?.dispose()
      gl.current = null
    }
  }, [ready])

  const losing = useMemo(() => {
    const out = !hover || asking ? [] : !alloc.has(hover.h) ? replaced(preview, alloc) : isSocket(g!.byHash.get(hover.h)!) ? [] : [hover.h]
    if (!hover || !out.length) return new Set<number>()
    const next = new Map(alloc)
    for (const h of out) next.delete(h)
    if (!alloc.has(hover.h)) for (const h of preview) next.set(h, 0)
    const left = prune(next, new Map([...socks].filter(([o]) => o !== hover.h)))
    return new Set([...alloc.keys()].filter((h) => !left.has(h)))
  }, [hover?.h, preview, alloc, g, ascId, asking, socks, infoOf])
  const roots = useMemo(() => new Set(([0, 1, 2, 3] as const).flatMap((m) => connected(m, alloc, socks).roots)), [alloc, g, ascId, socks, infoOf, gear])
  const attrIcon = useMemo(() => new Map(layout?.attributes.map((a) => [a.name, a.icon]) ?? []), [layout])
  // what a click would allocate; an open choice keeps showing its own way
  const way = useMemo(() => (asking && !alloc.has(asking) ? new Set(pathTo(asking, mode, alloc)) : previewSet), [asking, previewSet, alloc, mode, g])

  useEffect(() => {
    if (!gl.current || !layout || !g) return
    drawScene(gl.current, {
      layout,
      byHash: g.byHash,
      shows: visible,
      icon: (n) => (n.kind === 'attribute' && attrs.has(n.h) ? attrIcon.get(attrs.get(n.h)!) : (optionOf(n)?.icon ?? n.icon)),
      alloc,
      path: way,
      losing,
      hover: asking || hover?.h || 0,
      found: matchSet,
      root,
      roots,
      ascStart: asc?.start,
      jewels: seen,
      changed,
      lit: asking || hover?.h || 0,
      open: opened,
      art: asc?.name ?? ''
    })
  }, [layout, g, alloc, attrs, way, losing, hover?.h, asking, matchSet, root, roots, ascId, ready, seen, changed, opened, pictures === 1])
  useEffect(() => {
    if (!size.w || !size.h) return
    const id = requestAnimationFrame(() => gl.current?.draw(view, size.w, size.h))
    return () => cancelAnimationFrame(id)
  })

  // Undo (Ctrl+Z) takes back the last change; 1, 2, 3 (or the player's own keys) give the attribute passive under the cursor Strength,
  // Dexterity or Intelligence. The search box keeps its keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (isKey(e, 'undo')) {
        e.preventDefault()
        return undo()
      }
      const name = BASIC[(['str', 'dex', 'int'] as const).findIndex((k) => isKey(e, k))]
      const h = asking || hover?.h || 0
      if (!name || e.repeat || !isAttr(h)) return
      e.preventDefault()
      if (alloc.has(h) || pathTo(h, mode, alloc).length) pickAttr(h, name)
      else setMsg({ kind: 'error', text: root === undefined ? 'Pick a class and ascendancy first.' : "Can't reach that node from your tree." })
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  // Choices: Escape (B on a controller) closes them; the controller starts on the current one.
  const pickRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!asking) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      setAsking(0)
    }
    addEventListener('keydown', onKey, true)
    const id = padOn ? requestAnimationFrame(() => {
      const b = pickRef.current?.querySelector<HTMLElement>('button.on') ?? pickRef.current?.querySelector<HTMLElement>('button')
      if (b) padFocus(b)
    }) : 0
    return () => {
      removeEventListener('keydown', onKey, true)
      cancelAnimationFrame(id)
      if (padOn) padResume()
    }
  }, [asking])

  // The D-pad's targets: found once the view is still, so nothing heavy happens while it moves.
  const [still, setStill] = useState<View | null>(null)
  useEffect(() => {
    if (!padOn) return
    const id = setTimeout(() => setStill(view), 180)
    return () => clearTimeout(id)
  }, [view, padOn])
  const stops = useMemo(() => {
    if (!layout || !still || still.s >= 5) return []
    const [w, h] = [(size.w / 2) * still.s, (size.h / 2) * still.s]
    return layout.nodes.filter((n) => n.kind !== 'classStart' && visible(n) && Math.abs(n.x - still.cx) < w && Math.abs(n.y - still.cy) < h)
  }, [still, size, layout, alloc, ascId])

  if (!layout || !g || !build)
    return (
      <div className="tree-app win">
        <Title />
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
  const attrCount = (name: string) => [...attrs.values()].filter((v) => v === name).length
  const place = (n: TreeNodeView) => ({ left: (n.x - view.cx) / view.s + size.w / 2, top: (n.y - view.cy) / view.s + size.h / 2 })
  const asked = asking ? g.byHash.get(asking) : undefined
  /** Next to a passive, inside the map. */
  const beside = (n: TreeNodeView) => {
    const p = place(n)
    const r = sizeOf(n).frame / view.s + 14
    const left = p.left + r + 350 < size.w ? p.left + r : Math.max(8, p.left - r - 350)
    const top = Math.max(8, Math.min(p.top - 60, size.h - 340))
    return { left, top, maxHeight: size.h - top - 8 }
  }
  const an = asked?.kind === 'attribute' ? asked : undefined
  const jn = asked && isSocket(asked) ? asked : undefined
  const fixing = asked && !an && !jn ? changed.get(asked.h)?.turned : undefined
  const turnedList = [...changed].flatMap(([h, c]) => (c.turned ? [{ n: g.byHash.get(h)!, c }] : []))
  /** Names under the changed notables, or above where another name is in the way. */
  const names = () => {
    const taken: { x: number; y: number; w: number }[] = []
    const free = (x: number, y: number, w: number) => taken.every((t) => Math.abs(t.y - y) > 20 || Math.abs(t.x - x) > (t.w + w) / 2)
    return turnedList.map(({ n, c }) => {
      const p = place(n)
      const w = c.name!.length * 7.6 + 12
      const r = sizeOf(n).frame / view.s
      const y = free(p.left, p.top + r, w) ? p.top + r - 2 : p.top - r - 24
      taken.push({ x: p.left, y, w })
      return <span key={n.h} className={`tl-name ${alloc.has(n.h) ? 'on' : ''}`} style={{ left: p.left, top: y }}>{c.name}</span>
    })
  }
  const correct = async (h: number, to: string) => {
    const t = fixing?.at.timeless
    setAsking(0)
    if (!t) return
    const r = await window.poe.tree.fix(fixKey(t.by, t.number, fixing!.at.node.h), h, to)
    if (r.ok) setFixes(r.data)
    else setMsg({ kind: 'error', text: r.error })
  }
  /** Puts a timeless jewel in a socket: the one there gets the new number, or the build gets a new jewel. */
  const useNumber = async (h: number, by: Faction, number: number, who?: string) => {
    const there = jewels.find((j) => j.slot === socks.get(h))
    const same = there?.info?.conquered?.by === by ? there : undefined
    const text = same ? withNumber(same.text, number, who ?? timelessAt?.timeless?.who ?? TIMELESS[by].who[0]) : TIMELESS[by].text(number, who ?? TIMELESS[by].who[0])
    const r = await window.poe.tree.setJewel(file, same?.slot ?? '', text)
    if (!r.ok) return setMsg({ kind: 'error', text: r.error })
    setFinding(0)
    if (same) return
    // only one historic jewel works at a time: the other one leaves its socket
    const next: Socks = new Map([...socks].filter(([o, s]) => o !== h && !infoOf.get(s)?.conquered))
    next.set(h, r.data)
    commit(alloc, ascId, attrs, next)
    setMsg({ kind: 'info', text: `Added to this build's jewels as ${r.data}, and put in the socket.` })
  }
  const hn = hover ? g.byHash.get(hover.h) : undefined
  const hc = hn && changed.get(hn.h)
  const hj = hn && isSocket(hn) ? jewels.find((j) => j.slot === socks.get(hn.h)) : undefined
  const base = hn && display(hn)
  const hd = base && { name: hc?.name ?? base.name, stats: hc?.lines ?? (hn.kind === 'jewel' && hj ? [] : base.stats).map((text) => ({ text, from: false })) }

  return (
    <div className="tree-app win">
      <Title />
      <div className="tree-tools">
        <button className="btn small" onClick={fitView} title="Show the whole tree">Fit</button>
        <button className="btn small" data-pad-action="undo" disabled={!history.length} onClick={undo} title={keys.undo ? `Undo (${keys.undo})` : 'Undo'}>Undo</button>
        <button className="btn small primary" data-pad-action="save" disabled={!dirty} onClick={save}>Save</button>
      </div>
      <EditorMenu title="Passive Tree" />

      <div
        ref={boxRef}
        data-pad-pan
        data-view={`${view.cx} ${view.cy} ${view.s}`}
        className={`tree-canvas ${hover ? 'over' : ''}`}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onContextMenu={(e) => {
          const h = nodeAt(e)
          if (h && changed.get(h)?.turned && !trying) setAsking(asking === h ? 0 : h)
          else if (h) refund(h)
        }}
      >
        <canvas ref={canvasRef} />
        {/* The controller's D-pad steps between passives: it needs something to land on. */}
        {padOn && !asking && view.s < 5 && (
          <div className="tree-stops">
            {stops.map((n) => {
              const p = place(n)
              const r = sizeOf(n).frame / view.s
              return <i key={n.h} style={{ left: p.left - r, top: p.top - r, width: r * 2, height: r * 2 }} />
            })}
          </div>
        )}

        <div className="tree-attrs" title="What attribute passives on the way to your next passive grant" {...HOLD}>
          <div className="ta-pick">
            {BASIC.map((name) => (
              <button key={name} className={travel === name ? 'on' : ''} title={`${name} on the way to other passives`} onClick={() => setTravel(name)}>
                <img src={ATTR_ICON[name]} alt={name} />
                <b>{attrCount(name)}</b>
              </button>
            ))}
          </div>
          {unset.length > 0 ? (
            <button className="ta-foot act" onClick={() => wait() || commit(new Map(alloc), ascId, withAttrs(unset, travel))}>
              Set {unset.length} unchosen to {travel}
            </button>
          ) : (
            <div className="ta-foot">Attributes on the way</div>
          )}
        </div>
        <div className="tree-side" {...HOLD}>
          <div className={`tree-panel ${hasThird || counts.s3 ? 'three' : ''}`}>
            {CLASS_ICON[`../assets/game/tree/classicon/${className.toLowerCase()}.png`] && (
              <img className="tp-class" src={CLASS_ICON[`../assets/game/tree/classicon/${className.toLowerCase()}.png`]} alt="" />
            )}
            <button className="tp-name" title="Zoom to the ascendancy in the centre" onClick={() => setView({ cx: 0, cy: 0, s: (ASC_RING * 2.3) / Math.min(size.w, size.h) })}>
              {className || 'Passive Tree'}
            </button>
            {modes.map((m) => (
              <button key={m} className={`tp-row r${m} ${mode === m ? 'on' : ''}`} title={m === 0 ? 'Spend passive points' : `Spend weapon set ${m} points`} onClick={() => setMode(m)}>
                <span>{m === 0 ? 'Passive points' : `Weapon set ${m}`}</span>
                <b>{[counts.main, counts.s1, counts.s2, counts.s3][m]}</b>
              </button>
            ))}
            <div className="tp-row asc">
              <GameSelect
                value={ascId}
                placeholder="Ascendancy…"
                title="Choose the ascendancy"
                groups={g.classNames.map((c) => ({ label: c, colors: CLASS_COLORS[c], options: layout.ascendancies.filter((a) => a.className === c).map((a) => ({ value: a.id, label: a.name })) }))}
                onChange={(id) => id !== ascId && changeAscendancy(id)}
              />
              {asc && <b>{counts.asc}/8</b>}
            </div>
            <div className="tp-search">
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
            </div>
            <div className="tp-found">{q.length >= 2 ? `${matches.length} found${matches.length ? ' · Enter shows the next' : ''}` : ''}</div>
          </div>
        </div>

        {padSwap && (
          <div className="tree-swap">
            <PadHints items={[['swap', 'Swap to the overlay'], ['cursor', 'Free cursor']]} />
          </div>
        )}

        {(msg || dirty) && (
          <div className="tree-note">
            {msg && <span className={msg.kind === 'error' ? 'bad' : 'good'}>{msg.text}</span>}
            {dirty && <span className="bad">Unsaved</span>}
            {dirty && (
              <button data-pad-action="revert" title="Drop the changes and read the build file again" onClick={loadBuild} {...HOLD}>
                Revert
              </button>
            )}
          </div>
        )}

        {an && (
          <div className="tree-pick" data-pad-closable ref={pickRef} style={place(an)} {...HOLD}>
            {choices(alloc).map((c, i, all) => {
              const angle = ((i - (all.length - 1) / 2) * (all.length > 3 ? 42 : 52) * Math.PI) / 180
              const far = Math.max(86, sizeOf(an).frame / view.s + 50) + (all.length > 3 ? 18 : 0)
              return (
                <button key={c.name} className={attrs.get(an.h) === c.name ? 'on' : ''} style={{ left: Math.sin(angle) * far, top: -Math.cos(angle) * far }} onClick={() => pickAttr(an.h, c.name)}>
                  <img src={ATTR_ICON[c.name] ?? attrMore} alt="" />
                  <span>
                    {c.name}
                    {c.stats.map((x) => (
                      <em key={x}>{x}</em>
                    ))}
                  </span>
                </button>
              )
            })}
            {alloc.has(an.h) && (
              <button className="refund btn small" style={{ top: sizeOf(an).frame / view.s + 22 }} onClick={() => refund(an.h)}>
                Refund
              </button>
            )}
          </div>
        )}

        {jn && (
          <div className="tree-jewels" data-pad-closable ref={pickRef} style={beside(jn)} {...HOLD}>
            <div className="tj-title">{jn.granted ? 'Sinister Jewel Socket' : 'Jewel Socket'}</div>
            <div className="tj-list">
              {[...jewels].sort((a, b) => jewelNumber(a.slot) - jewelNumber(b.slot)).map((j) => {
                const why = j.info ? blocked(jn, j.slot, j.info) : reading ? 'reading…' : 'Path of Building cannot read this jewel'
                const head = itemHead(j.text)
                const at = [...socks].find(([, s]) => s === j.slot)?.[0]
                return (
                  <button key={j.slot} className={at === jn.h ? 'on' : ''} disabled={Boolean(why)} onClick={() => pickJewel(jn.h, j.slot)}>
                    <img src={jewelArt(head.name, head.base, j.text)} alt="" />
                    <span>
                      <b className={`rar-${head.rarity}`}>{head.name}</b>
                      {j.info?.lines.slice(0, 6).map((l, i) => <em key={i}>{l}</em>)}
                      {(why || (at && at !== jn.h)) && <i>{why ?? 'In another socket: this moves it here'}</i>}
                    </span>
                  </button>
                )
              })}
              {!jewels.length && <div className="tj-none">No jewels yet. Make or paste them in this build's Gear section, under Jewels.</div>}
            </div>
            <div className="tj-foot">
              {!jn.asc && jn.granted === undefined && <button className="btn small" onClick={() => (setAsking(0), setFinding(jn.h))}>Find a timeless jewel</button>}
              {socks.has(jn.h) && <button className="btn small" onClick={() => pickJewel(jn.h, '')}>Empty the socket</button>}
              {alloc.has(jn.h) && <button className="btn small" onClick={() => refund(jn.h)}>Refund</button>}
              {!socks.has(jn.h) && !alloc.has(jn.h) && <button className="btn small" onClick={() => setAsking(0)}>Close</button>}
            </div>
          </div>
        )}

        {view.s < 4.2 && <div className="tl-names">{names()}</div>}

        {asked && fixing && (
          <div className="tree-jewels tl-fix" data-pad-closable ref={pickRef} style={beside(asked)} {...HOLD}>
            <div className="tj-title">What the game shows here</div>
            <div className="tj-list">
              {Object.entries(fixing.at.info.conquered!.notables).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, p]) => (
                <button key={id} className={id === fixing.id ? 'on' : ''} onClick={() => correct(asked.h, id)}>
                  <NotableIcon icon={p.icon} />
                  <span>
                    <b>{p.name}</b>
                    {p.stats.map((x) => <em key={x}>{x}</em>)}
                  </span>
                </button>
              ))}
            </div>
            <div className="tj-foot">
              {fixing.fixed && <button className="btn small" onClick={() => correct(asked.h, '')}>As worked out</button>}
              <button className="btn small" onClick={() => setAsking(0)}>Close</button>
            </div>
          </div>
        )}

        {finding && g.byHash.get(finding) ? (
          <div className="tl-panel" {...HOLD}>
            <NumberFinder
              start={working.find((p) => p.node.h === finding)?.timeless}
              kinds={kinds}
              sockets={[...new Set([finding, ...alloc.keys()])].map((h) => g.byHash.get(h)!).filter((n) => n && n.kind === 'jewel' && !n.asc && n.granted === undefined && known(n.h)).map((n) => ({ h: n.h, id: n.id, open: alloc.has(n.h) }))}
              socket={finding}
              onSocket={(h) => (setFinding(h), centerOn(h, 2.6))}
              file={file}
              around={(by) => {
                const like = kinds[by] && placed(g.byHash.get(finding)!, '', kinds[by]!, 0, layout.nodes)
                return like ? layout.nodes.filter((n) => turns(n) && visible(n) && near(like, n)).map((n) => ({ h: n.h, have: alloc.has(n.h) })) : []
              }}
              onShow={(by, number) => setTrying(number === null ? null : { by, number })}
              onUse={(h, by, number, who) => useNumber(h, by, number, who)}
              onError={(text) => setMsg({ kind: 'error', text })}
              onClose={() => setFinding(0)}
            />
          </div>
        ) : timelessAt ? (
          <div className="tl-panel" {...HOLD}>
            <TimelessList
              at={timelessAt}
              list={turnedList.filter(({ n }) => alloc.has(n.h))}
              onPick={(h) => (centerOn(h), setAsking(h))}
              onNumber={(n) => useNumber(timelessAt.node.h, timelessAt.timeless!.by, n, timelessAt.timeless!.who)}
              onFind={() => (setAsking(0), centerOn(timelessAt.node.h, 2.6), setFinding(timelessAt.node.h))}
            />
          </div>
        ) : null}

        {hn && hd && hover && !asking && (
          <div className="tree-tip" style={{ left: Math.min(hover.x + 22, size.w - 400), top: Math.max(4, Math.min(hover.y + 22, size.h - 120 - hd.stats.reduce((k, s) => k + s.text.length, hj?.text.length ?? 0) * 0.6 - hd.stats.length * 12 - (hn.flavour ? 60 : 0))) }}>
            <div className={`tip-name h-${hn.asc ? 'ascendancy' : HEAD[hn.kind]}`}>{hd.name}</div>
            {hc?.turned && <div className="tip-was">was {base!.name}</div>}
            {hd.stats.map((s, i) => (
              <div key={i} className={`tip-stat ${s.from ? 'jewel' : ''}`}>{s.text}</div>
            ))}
            {hc && <div className="tip-foot">{hc.unknown ? `Conquered by ${hc.by.join(', ')}. What it becomes depends on the jewel's number, and this version does not know this socket: shown as it was` : `Changed by ${hc.by.join(', ')}${hc.turned ? (hc.turned.fixed ? ', as you corrected it' : `, number ${hc.turned.at.timeless!.number}`) : ''}`}{hc.turned && !trying && <><br />Not what the game shows? Right-click to correct it</>}</div>}
            {hj && (
              <div className="tip-jewel">
                <div className={`rar-${(hj.info?.rarity ?? 'rare').toLowerCase()}`}>{hj.info?.name ?? hj.slot}</div>
                {hj.info && hj.info.name !== hj.info.base && <div className="muted">{hj.info.base}</div>}
                {hj.info?.lines.map((l, i) => <div key={i} className="tip-stat">{l}</div>)}
              </div>
            )}
            {hn.flavour && <div className="tip-flavour">{hn.flavour}</div>}
            {hn.kind === 'attribute' && !attrs.has(hn.h) && alloc.has(hn.h) && <div className="tip-foot">No attribute chosen: it adds nothing in the simulator</div>}
            {hn.kind === 'attribute' && (alloc.has(hn.h) || preview.length > 0) && <div className="tip-foot">{([['str', 'Strength'], ['dex', 'Dexterity'], ['int', 'Intelligence']] as const).filter(([k]) => keys[k]).map(([k, name]) => `${keys[k]} ${name}`).join(' · ')}</div>}
            <div className="tip-foot">
              {hn.kind === 'classStart' || hn.kind === 'ascStart'
                ? 'Starting point'
                : isSocket(hn) && (alloc.has(hn.h) || opened.has(hn.h))
                  ? `Click to ${hj ? 'change the' : 'choose a'} jewel${alloc.has(hn.h) ? ', right-click to refund' : ''}`
                : alloc.has(hn.h)
                  ? `Allocated${alloc.get(hn.h) ? ` with weapon set ${alloc.get(hn.h)} points` : ''} · ${hn.kind === 'attribute' ? 'click to change, right-click to refund' : 'click to refund'}`
                  : preview.length
                    ? `Click to ${hn.kind === 'attribute' ? 'choose an attribute' : 'allocate'}: ${preview.length} point${preview.length === 1 ? '' : 's'}${mode && !hn.asc ? ` (weapon set ${mode})` : ''}${replaced(preview, alloc).map((h) => `, in place of ${g.byHash.get(h)?.name}`).join('')}`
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
