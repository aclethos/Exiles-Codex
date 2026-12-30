// What socketed jewels do to the passives around them, worked out the way Path of Building does it
// (its ModParser and CalcSetup), so the tree shows what the simulator counts.
import { isSocket } from '../../../shared/jewels'
import { fixKey, hidden, known, pick, timelessOf, turns, type Timeless, type TimelessFixes } from '../../../shared/timeless'
import type { JewelInfo, TreeNodeView } from '../../../shared/types'

const ART = import.meta.glob('../assets/game/tree/jewel/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** The game's picture of a jewel: a few uniques have their own, the rest look like their base type. */
export function jewelKind(name: string, base: string): string {
  const has = (s: string) => ART[`../assets/game/tree/jewel/${s}.png`]
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '-')
  return has(slug(name)) ? slug(name) : has(slug(base)) ? slug(base) : 'diamond'
}
/** The same from item text: a magic jewel's base is inside its name. */
export function jewelArt(name: string, base: string, text: string): string {
  const found = /(Time-Lost )?(Ruby|Emerald|Sapphire|Diamond)/.exec(base) ?? /^(?:.* )?(Time-Lost )?(Ruby|Emerald|Sapphire|Diamond)\b/m.exec(text)
  return ART[`../assets/game/tree/jewel/${jewelKind(name, found ? (found[1] ?? '') + found[2] : base)}.png`]
}

/** Baryanic Leylines: "Non-Unique Time-Lost Jewels have 40% increased radius". */
export const widerBy = (n?: TreeNodeView): number => Number(n?.stats.map((s) => /^Non-Unique Time-Lost Jewels have (\d+)% increased radius/i.exec(s)?.[1]).find(Boolean) ?? 0)

export interface Placed {
  node: TreeNodeView
  slot: string
  info: JewelInfo
  radius?: { inner: number; outer: number }
  timeless?: Timeless & { turn: (passive: number) => { id: string; fixed: boolean } }
  centres: TreeNodeView[] // what the radius is around: the socket, or keystones a jewel names
}
export function place(node: TreeNodeView, slot: string, info: JewelInfo, wider: number, nodes: TreeNodeView[], fixes: TimelessFixes = {}): Placed {
  // sockets nothing leads to, and the Lich's, have no surroundings
  const around = info.around && new Set(info.around)
  const centres = around ? nodes.filter((n) => n.kind === 'keystone' && !n.asc && around.has(n.name.toLowerCase())) : [node]
  const r = !around && (node.granted !== undefined || node.asc) ? undefined : info.radius
  const k = r && info.subType === 'Radius' && info.rarity !== 'UNIQUE' ? 1 + wider / 100 : 1
  const t = info.conquered ? timelessOf(info.lines.join('\n')) : null
  let timeless: Placed['timeless']
  if (t && known(node.h)) {
    const own = fixes[fixKey(t.by, t.number, node.h)] ?? {}
    const hid = hidden(t.by, t.number, node.h)
    timeless = { ...t, turn: (h) => (own[h] ? { id: own[h], fixed: true } : { id: pick(t.by, hid, h), fixed: false }) }
  }
  return { node, slot, info, centres, timeless, radius: r && { inner: r.inner * k, outer: r.outer * k } }
}
export function near(p: Placed, n: TreeNodeView): boolean {
  if (!p.radius || n.asc || n.h === p.node.h || n.granted !== undefined) return false
  const { inner, outer } = p.radius
  return p.centres.some((c) => {
    const d = Math.hypot(n.x - c.x, n.y - c.y)
    return c.h !== n.h && d <= outer && d >= inner
  })
}

/** "Art/…/KalguuranStrNotable.dds" -> the name in our atlas. */
export const iconName = (path: string): string => path.split('/').pop()!.replace(/\.dds$/, '')

/** A passive as jewels leave it. */
export interface Changed {
  name?: string
  icon?: string
  lines: { text: string; from: boolean }[] // from: added or changed by a jewel
  by: string[]
  kind: string // the first jewel's picture, for its colour
  unknown?: boolean // conquered, but this version doesn't know the socket's number
  turned?: { id: string; fixed: boolean; at: Placed } // a notable a timeless jewel made another one of
}

const num = /\d+(?:\.\d+)?/
/** "5% increased X" with an effect applied, rounded down as Path of Building does. */
function scale(line: string, inc: number): string {
  if (!inc) return line
  return line.replace(num, (v) => {
    const x = Number(v) * (1 + inc / 100)
    const p = v.includes('.') ? 100 : 1
    return String(Math.floor(Math.round(x * p * 100) / 100) / p)
  })
}

const KIND: Record<string, (n: TreeNodeView) => boolean> = {
  small: (n) => n.kind === 'normal',
  notable: (n) => n.kind === 'notable',
  attribute: (n) => n.kind === 'attribute'
}

export function change(n: TreeNodeView, own: { name: string; stats: string[] }, jewels: Placed[]): Changed | null {
  const on = jewels.filter((p) => near(p, n))
  if (!on.length || isSocket(n) || n.kind === 'classStart') return null
  let stats = own.stats
  const out: Changed = { lines: [], by: [], kind: '' }
  const touch = (p: Placed) => {
    if (!out.by.includes(p.info.name)) out.by.push(p.info.name)
    out.kind ||= jewelKind(p.info.name, p.info.base)
  }
  const added: string[] = []
  for (const p of on) {
    const c = p.info.conquered
    if (!c) continue
    const turn = turns(n) ? p.timeless?.turn(n.h) : undefined
    const to = turn ? c.notables[turn.id] : n.kind === 'keystone' ? c.keystone : n.kind === 'normal' ? c.small : undefined
    if (turn && to) out.turned = { ...turn, at: p }
    if (to) {
      out.name = to.name
      out.icon = iconName(to.icon)
      stats = to.stats
    } else if (n.kind === 'attribute' && c.attribute) added.push(c.attribute)
    else if (n.kind === 'attribute') continue
    else out.unknown = true
    touch(p)
  }
  let inc = 0
  for (const p of on)
    for (const l of p.info.lines) {
      const also = /^(Small|Notable|Attribute) Passive Skills in Radius also grant (.+)$/i.exec(l) ?? /^Conquered (Small|Notable|Attribute) Passive Skills also grant (.+)$/i.exec(l)
      const eff = /^(\d+)% (increased|reduced) Effect of (Small|Notable) Passive Skills in Radius$/i.exec(l)
      const which = (also?.[1] ?? eff?.[3])?.toLowerCase()
      if (!which || !KIND[which](n)) continue
      if (also && which !== 'attribute') added.push(also[2])
      else if (eff) inc += Number(eff[1]) * (eff[2].toLowerCase() === 'reduced' ? -1 : 1)
      else continue
      touch(p)
    }
  if (!out.by.length) return null
  const mark = Boolean(out.name)
  out.lines = stats.map((s) => ({ text: scale(s, inc), from: mark || inc !== 0 }))
  for (const raw of added) {
    // numbers add up when the wording is the same, as on the game's own tooltip
    const a = scale(raw, inc)
    const bare = (s: string) => s.replace(num, '#').toLowerCase()
    const same = out.lines.find((l) => bare(l.text) === bare(a))
    if (same) {
      same.text = same.text.replace(num, (v) => String(Math.round((Number(v) + Number(num.exec(a)![0])) * 100) / 100))
      same.from = true
    } else out.lines.push({ text: a, from: true })
  }
  return out
}
