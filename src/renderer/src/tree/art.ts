// Turns a passive tree and what is allocated on it into the game's picture: class art and ring,
// cluster patterns, lines, icons and frames. Sizes are the game's, in tree units (half widths).
import atlasJson from '../assets/game/tree/atlas.json'
import iconsUrl from '../assets/game/tree/icons.webp'
import framesUrl from '../assets/game/tree/frames.webp'
import masteryUrl from '../assets/game/tree/mastery.webp'
import linesUrl from '../assets/game/tree/lines.png'
import ringUrl from '../assets/game/tree/ring.webp'
import ringOnUrl from '../assets/game/tree/ring-active.webp'
import jewelsUrl from '../assets/game/tree/jewels.webp'
import type { Placed } from './jewels'
import { jewelKind } from './jewels'
import type { TreeEdge, TreeLayout, TreeNodeView } from '../../../shared/types'
import { Quads, type Tint, type TreeGl, WHITE } from './gl'

const classArt = import.meta.glob('../assets/game/tree/class/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const atlas = atlasJson as unknown as { icons: Record<string, number[]>; frames: Record<string, number[]>; mastery: Record<string, number[]>; jewels: Record<string, number[]>; lines: Record<string, number[]> }
const SIZE = { icons: [4096, 2494], frames: [2048, 1444], mastery: [3600, 2283], lines: [256, 775], ring: [2048, 2048], jewels: [2328, 1206], art: [1200, 1200] } as const

const FRAMES: Record<string, [string, string, string]> = {
  normal: ['PSSkillFrameActive', 'PSSkillFrameHighlighted', 'PSSkillFrame'],
  notable: ['NotableFrameAllocated', 'NotableFrameCanAllocate', 'NotableFrameUnallocated'],
  keystone: ['KeystoneFrameAllocated', 'KeystoneFrameCanAllocate', 'KeystoneFrameUnallocated'],
  jewel: ['JewelFrameAllocated', 'JewelFrameCanAllocate', 'JewelFrameUnallocated'],
  ascStart: ['AscendancyMiddle', 'AscendancyMiddle', 'AscendancyMiddle']
}

/** A changed passive's icon, for the page itself: where it is in the jewels picture. */
export function turnedIcon(name: string, size: number): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } | undefined {
  const at = atlas.jewels[name]
  if (!at) return undefined
  const k = size / at[2]
  return { backgroundImage: `url(${jewelsUrl})`, backgroundSize: `${SIZE.jewels[0] * k}px auto`, backgroundPosition: `${-at[0] * k}px ${-at[1] * k}px` }
}

/** Half widths of a passive's icon and frame. */
export function sizeOf(n: TreeNodeView): { icon: number; frame: number } {
  if (n.socket) return { icon: 0, frame: 100 }
  if (n.kind === 'ascStart') return { icon: 0, frame: 50 }
  if (n.kind === 'classStart') return { icon: 0, frame: 0 }
  if (n.kind === 'jewel') return { icon: 0, frame: n.asc ? 80 : 76 }
  if (n.asc) return n.kind === 'normal' ? { icon: 37, frame: 80 } : { icon: 54, frame: 100 }
  if (n.kind === 'keystone') return { icon: 82, frame: 120 }
  if (n.kind === 'notable') return { icon: 54, frame: 80 }
  return { icon: 37, frame: 54 }
}

/** Colour laid over a gold frame for passives paid with weapon set points: 1 green, 2 red, 3 blue. */
const SET_TINT: Tint[] = [WHITE, [0.45, 1, 0.35, 1], [1, 0.36, 0.28, 1], [0.42, 0.7, 1, 1]]
/** The light round passives a jewel changes: none of the weapon sets' green, red or blue. */
const JEWEL_TINT: Record<string, Tint> = { 'heroic-tragedy': [0.4, 1, 1, 1], 'undying-hate': [0.95, 0.9, 0.25, 1] }
const SET_LINE = ['', 'Green', 'Red', 'Blue']

export interface Scene {
  layout: TreeLayout
  byHash: Map<number, TreeNodeView>
  shows: (n: TreeNodeView) => boolean
  icon: (n: TreeNodeView) => string | undefined
  alloc: Map<number, number>
  path: Set<number> // would be allocated by a click on what the pointer is on
  losing: Set<number> // would be refunded by it
  hover: number
  found: Set<number> // search results
  root?: number
  roots: Set<number> // every starting point open to the build
  ascStart?: number
  jewels: Placed[] // in the sockets
  changed: Map<number, { kind: string; icon?: string }> // passives they change
  open: Set<number> // sockets opened without a point
  lit?: number // socket whose radius stands out
  art: string // class or ascendancy whose picture is in the middle
}

function line(q: Quads, e: TreeEdge, a: TreeNodeView, b: TreeNodeView, style: string): void {
  const [y, th] = atlas.lines[style] ?? atlas.lines.CharacterNormal
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const d = Math.hypot(dx, dy)
  if (!d) return
  const r = e.arc?.r ?? 0
  if (r && d < r * 2) {
    const k = (Math.sqrt(r * r - (d * d) / 4) / d) * (e.arc!.sweep ? 1 : -1)
    const cx = (a.x + b.x) / 2 - dy * k
    const cy = (a.y + b.y) / 2 + dx * k
    const from = Math.atan2(a.y - cy, a.x - cx)
    let turn = Math.atan2(b.y - cy, b.x - cx) - from
    if (turn > Math.PI) turn -= 2 * Math.PI
    if (turn < -Math.PI) turn += 2 * Math.PI
    const n = Math.max(1, Math.ceil(Math.abs(turn) / 0.09))
    const at = (i: number, out: boolean): number[] => {
      const t = from + (turn * i) / n
      const [cs, sn, w] = [Math.cos(t), Math.sin(t), out ? th / 2 : -th / 2]
      return [cx + cs * r, cy + sn * r, (Math.abs(turn) * r * i) / n, out ? y : y + th, cs * w, sn * w]
    }
    for (let i = 0; i < n; i++) q.shape([at(i, true), at(i + 1, true), at(i + 1, false), at(i, false)])
    return
  }
  const [nx, ny] = [((-dy / d) * th) / 2, ((dx / d) * th) / 2]
  q.shape([[a.x, a.y, 0, y + th, nx, ny], [b.x, b.y, d, y + th, nx, ny], [b.x, b.y, d, y, -nx, -ny], [a.x, a.y, 0, y, -nx, -ny]])
}

export function drawScene(gl: TreeGl, s: Scene): void {
  gl.image('icons', iconsUrl)
  gl.image('frames', framesUrl)
  gl.image('mastery', masteryUrl)
  gl.image('lines', linesUrl, true)
  gl.image('ring', ringUrl)
  gl.image('ringOn', ringOnUrl)
  gl.image('jewels', jewelsUrl)
  const file = s.art && `../assets/game/tree/class/${s.art.toLowerCase().replace(/[^a-z]+/g, '-')}.webp`
  const artName = file && classArt[file] ? 'art:' + s.art : ''
  if (artName) gl.image(artName, classArt[file])
  gl.keep(new Set(['icons', 'frames', 'mastery', 'lines', 'ring', 'ringOn', 'jewels', artName]))

  const art = new Quads(artName, ...SIZE.art)
  if (artName) art.rect(0, 0, 1500, 1500, [0, 0, 1200, 1200])
  const ringOn = new Quads('ringOn', ...SIZE.ring)
  const ring = new Quads('ring', ...SIZE.ring)
  const whole = [0, 0, 2048, 2048]
  const start = s.root === undefined ? undefined : s.byHash.get(s.root)
  if (start) ringOn.rect(0, 0, 2000, 2000, whole, WHITE, 1, Math.PI / 2 + Math.atan2(start.y, start.x))
  ring.rect(0, 0, 2000, 2000, whole)

  const have = (h: number) => s.alloc.has(h) || s.path.has(h) || s.roots.has(h) || h === s.ascStart
  const fx = new Quads('mastery', ...SIZE.mastery)
  const pattern = (x: number, y: number, name: string, on: boolean) => atlas.mastery[name] && fx.rect(x, y, 380, 376, atlas.mastery[name], on ? WHITE : [1, 1, 1, 0.15])
  for (const i of s.layout.images) if (!i.needs || i.needs.every((h) => s.alloc.has(h))) pattern(i.x, i.y, i.fx, i.of.some((h) => s.alloc.has(h)))

  const linesOff = new Quads('lines', ...SIZE.lines)
  const linesOn = new Quads('lines', ...SIZE.lines, 'line')
  for (const e of s.layout.edges) {
    const a = s.byHash.get(e.a)!
    const b = s.byHash.get(e.b)!
    if (!s.shows(a) || !s.shows(b)) continue
    const both = have(e.a) && have(e.b)
    const [inA, inB] = [s.alloc.has(e.a), s.alloc.has(e.b)]
    const family = a.asc ? 'CharacterAscendancy' : e.planned ? 'CharacterPlanned' : 'Character'
    if (both && (s.path.has(e.a) || s.path.has(e.b))) line(linesOn, e, a, b, family + 'Intermediate')
    else if (both && (inA || inB)) {
      const set = Math.max(s.alloc.get(e.a) ?? 0, s.alloc.get(e.b) ?? 0)
      const lose = s.losing.has(e.a) || s.losing.has(e.b)
      line(linesOn, e, a, b, lose ? 'IntermediateRed' : set && !a.asc ? 'Active' + SET_LINE[set] : family + 'Active')
    } else line(linesOff, e, a, b, family + 'Normal')
  }

  const circles = new Quads('jewels', ...SIZE.jewels)
  const gems = new Quads('jewels', ...SIZE.jewels)
  for (const j of s.jewels) {
    if (j.radius) {
      const by = j.info.conquered?.by
      const c = atlas.jewels[by ? 'circle-' + by : 'circle']
      const a = s.lit === j.node.h ? 1 : 0.75
      for (const at of j.centres) for (const r of [j.radius.outer, j.radius.inner]) if (r) circles.rect(at.x, at.y, r, r, c, [1, 1, 1, a])
    }
    const g = atlas.jewels[jewelKind(j.info.name, j.info.base)]
    const m = sizeOf(j.node).frame
    if (g) gems.rect(j.node.x, j.node.y, m, m, g)
  }

  const icons = new Quads('icons', ...SIZE.icons)
  const turnedIcons = new Quads('jewels', ...SIZE.jewels)
  const frames = new Quads('frames', ...SIZE.frames)
  const halo = new Quads('frames', ...SIZE.frames)
  const glow = new Quads('frames', ...SIZE.frames, 'ring')
  for (const n of s.layout.nodes) {
    if (!s.shows(n) || n.kind === 'classStart') continue
    const set = s.alloc.get(n.h)
    const on = set !== undefined || n.h === s.ascStart || s.open.has(n.h)
    const way = s.path.has(n.h)
    const lose = s.losing.has(n.h)
    const size = sizeOf(n)
    if (n.fx) pattern(n.x, n.y, n.fx, on)
    const icon = size.icon && atlas.icons[s.icon(n) ?? '']
    const lit = on || way || n.h === s.hover
    const jewel = s.changed.get(n.h)
    const turned = jewel?.icon && atlas.jewels[jewel.icon]
    if (turned) turnedIcons.rect(n.x, n.y, size.icon, size.icon, turned, lit ? WHITE : [0.5, 0.5, 0.5, 1], lit ? 1 : 0.55)
    if (jewel) {
      const m = size.frame * 1.45
      const c = JEWEL_TINT[jewel.kind] ?? [0.86, 0.97, 1, 1]
      halo.rect(n.x, n.y, m, m, atlas.frames.SearchRing, on ? c : [c[0], c[1], c[2], 0.3])
    }
    if (icon && !turned) icons.rect(n.x, n.y, size.icon, size.icon, icon, lit ? WHITE : [0.5, 0.5, 0.5, 1], lit ? 1 : 0.55)
    const names = n.frame && n.kind !== 'ascStart' ? n.frame : FRAMES[n.kind === 'attribute' ? 'normal' : n.kind]
    const frame = atlas.frames[names[on || n.h === s.hover ? 0 : way ? 1 : 2]] ?? atlas.frames.PSSkillFrame
    const tint: Tint = lose ? [1, 0.3, 0.25, 1] : on && set ? SET_TINT[set] : WHITE
    frames.rect(n.x, n.y, size.frame, (size.frame * frame[3]) / frame[2], frame, tint)
    if (s.found.has(n.h)) {
      const m = size.frame * 1.55
      const [ix, iy, w, h] = atlas.frames.SearchRing
      glow.shape([[n.x, n.y, ix, iy, -m, -m], [n.x, n.y, ix + w, iy, m, -m], [n.x, n.y, ix + w, iy + h, m, m], [n.x, n.y, ix, iy + h, -m, m]])
    }
  }
  gl.scene([art, ringOn, ring, fx, circles, linesOff, linesOn, halo, icons, turnedIcons, frames, gems, glow])
}
