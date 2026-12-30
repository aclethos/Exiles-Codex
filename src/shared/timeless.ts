// Timeless jewels: which notable each notable around one becomes. The game works it out from the jewel's
// number and the socket it is in, in two steps with the same small random number generator (TinyMT32, by
// Saito and Matsumoto): number and socket give a hidden number, and hidden number and passive pick a notable
// by weight. The name on the jewel only decides its keystone. Weights and socket numbers come from the
// game's own tables (AlternatePassiveSkills, PassiveJewelSlots). Method worked out with the help of PoE 2 Hub.
import data from './timeless.json'
import type { TreeNodeView } from './types'

export type Faction = 'kalguur' | 'abyss'
export interface Timeless {
  by: Faction
  number: number
  who: string // "Vorana"
}
export interface TimelessKind {
  name: string
  row: number // the game's number for this kind of jewel
  min: number
  max: number
  who: string[]
  line: (n: number | string, who: string) => string
  text: (n: number, who: string) => string // the item as the game copies it
}
const item = (name: string, body: string[]) => ['Item Class: Jewels', 'Rarity: Unique', name, 'Timeless Jewel', '--------', 'Limited to: 1 Historic', 'Radius: Very Large', '--------', 'Item Level: 82', '--------', ...body, 'Historic'].join('\n')
const heroic = (n: number | string, who: string) => `Remembrancing ${n} songworthy deeds by the line of ${who}`
const undying = (n: number | string, who: string) => `Glorifying the defilement of ${n} souls in tribute to ${who}`
export const TIMELESS: Record<Faction, TimelessKind> = {
  kalguur: {
    name: 'Heroic Tragedy', row: 6, min: 100, max: 8000, who: ['Vorana', 'Medved', 'Olroth'], line: heroic,
    text: (n, who) => item('Heroic Tragedy', [heroic(n, who), 'Passives in radius are Conquered by the Kalguur'])
  },
  abyss: {
    name: 'Undying Hate', row: 7, min: 79, max: 30977, who: ['Amanamu', 'Kulemak', 'Kurgal', 'Tecrod', 'Ulaman'], line: undying,
    text: (n, who) => item('Undying Hate', [undying(n, who), 'Passives in radius are Conquered by the Abyssals'])
  }
}

// an advanced copy adds the range: "4321(100-8000)"
const LINES: [Faction, RegExp][] = [
  ['kalguur', /(Remembrancing )(\d+)((?:\([\d-]+\))? songworthy deeds by the line of )(\w+)/i],
  ['abyss', /(Glorifying the defilement of )(\d+)((?:\([\d-]+\))? souls in tribute to )(\w+)/i]
]
/** What a copied timeless jewel says, or nothing. */
export function timelessOf(text: string): Timeless | null {
  for (const [by, re] of LINES) {
    const m = re.exec(text)
    if (m) return { by, number: Number(m[2]), who: m[4] }
  }
  return null
}
/** The same jewel with another number or name: its other lines stay. */
export function withNumber(text: string, n: number, who: string): string {
  return LINES.reduce((t, [, re]) => t.replace(re, (_m, a, _n, b, _w) => a + n + b.replace(/\([\d-]+\)/, '') + who), text)
}

// ---------------------------------------------------------------- TinyMT32
const [MAT1, MAT2, TMAT] = [0x8f7011ee | 0, 0xfc78ff1f | 0, 0x3793fdff | 0]
const s = new Int32Array(4)
function step(): void {
  let y = s[3]
  let x = (s[0] & 0x7fffffff) ^ s[1] ^ s[2]
  y ^= y << 1
  x ^= (x >>> 1) ^ y
  s[0] = s[1]
  s[1] = s[2]
  s[2] = y ^ (x << 10)
  s[3] = x
  if (x & 1) {
    s[1] ^= MAT1
    s[2] ^= MAT2
  }
}
function next(): number {
  step()
  const a = (s[0] + (s[2] >>> 8)) | 0
  return (s[3] ^ a ^ (a & 1 ? TMAT : 0)) >>> 0
}
const f1 = (x: number) => Math.imul(x ^ (x >>> 27), 1664525)
const f2 = (x: number) => Math.imul(x ^ (x >>> 27), 1566083941)
/** Starts the generator from up to seven keys; those past `n` count as nothing. */
function seed(n: number, a: number, b: number, c: number, d = 0): void {
  s[0] = 0
  s[1] = MAT1
  s[2] = MAT2
  s[3] = TMAT
  let r = f1(s[0] ^ s[1] ^ s[3])
  s[1] += r
  r += n
  s[2] += r
  s[0] = r
  let i = 1
  for (let j = 0; j < 7; j++) {
    r = f1(s[i] ^ s[(i + 1) & 3] ^ s[(i + 3) & 3])
    s[(i + 1) & 3] += r
    r += (j === 0 ? a : j === 1 ? b : j === 2 ? c : j === 3 ? d : 0) + i
    s[(i + 2) & 3] += r
    s[i] = r
    i = (i + 1) & 3
  }
  for (let j = 0; j < 4; j++) {
    r = f2((s[i] + s[(i + 1) & 3] + s[(i + 3) & 3]) | 0)
    s[(i + 1) & 3] ^= r
    r -= i
    s[(i + 2) & 3] ^= r
    s[i] = r
    i = (i + 1) & 3
  }
  for (let j = 0; j < 8; j++) step()
}

const pools = data.pools as unknown as Record<Faction, [string, number][]>
const rows = data.sockets as Record<string, number>
/** Whether the game's list of sockets has this one. */
export const known = (socket: number): boolean => rows[socket] !== undefined
/** The hidden number of a jewel in a socket. */
export function hidden(by: Faction, number: number, socket: number): number {
  seed(5, number, TIMELESS[by].row, 1, rows[socket])
  return (next() & 0xffff) ^ 0x8000
}
/** What a notable becomes ("kalguur_notable12"), from the hidden number. */
export function pick(by: Faction, hid: number, passive: number): string {
  const pool = pools[by]
  seed(3, passive, hid, 12345)
  next()
  let [sum, out] = [0, 0]
  for (let i = 0; i < pool.length; i++) {
    const w = pool[i][1]
    sum += w
    if (next() % sum < w) out = i
  }
  return pool[out][0]
}

// ---------------------------------------------------------------- corrections
/** What the player saw in game where it differs from the calculation: jewel and socket -> passive -> notable. */
export type TimelessFixes = Record<string, Record<string, string>>
export const fixKey = (by: Faction, number: number, socket: number): string => `${by}:${number}:${socket}`

/** What each of these passives becomes, the player's corrections included. */
export function turned(t: { by: Faction; number: number }, socket: number, passives: number[], fixes: TimelessFixes = {}): Record<number, string> {
  if (!known(socket)) return {}
  const own = fixes[fixKey(t.by, t.number, socket)] ?? {}
  const hid = hidden(t.by, t.number, socket)
  return Object.fromEntries(passives.map((p) => [p, own[p] ?? pick(t.by, hid, p)]))
}
/** Passives a timeless jewel turns into another notable when it reaches them. */
export const turns = (n: TreeNodeView): boolean => n.kind === 'notable' && !n.asc

/** Every notable a jewel of this kind can give. */
export const outcomes = (by: Faction): string[] => pools[by].map(([id]) => id)

// ---------------------------------------------------------------- finding a number
/** What one jewel does for a build. */
export interface Power {
  dps: number
  ehp: number
}
export type Goal = 'dps' | 'ehp' | 'both'
/** A result as a gain over the build as it is, in percent; both goals count the same. */
export const gain = (p: Power, now: Power, goal: Goal): number => {
  const part = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : 0)
  return (goal === 'ehp' ? 0 : part(p.dps, now.dps)) + (goal === 'dps' ? 0 : part(p.ehp, now.ehp))
}
export interface BestJewel extends Power {
  number: number
  who?: string // only when the name matters: a keystone is in reach
  each: Record<string, number>
}
export interface BestJewels {
  now: Power
  passives: number // notables taken in the jewel's reach
  list: BestJewel[]
}
/** The numbers whose notables add up to the most, by what each notable is worth. */
export async function rankNumbers(by: Faction, socket: number, passives: number[], worth: Record<string, number>, top: number, fixes: TimelessFixes): Promise<number[]> {
  const kind = TIMELESS[by]
  const best: [number, number][] = []
  let rest = Date.now()
  for (let number = kind.min; number <= kind.max; number++) {
    if (Date.now() - rest > 12) {
      await new Promise((r) => setTimeout(r))
      rest = Date.now()
    }
    const hid = hidden(by, number, socket)
    const own = fixes[fixKey(by, number, socket)]
    let sum = 0
    for (const p of passives) sum += worth[own?.[p] ?? pick(by, hid, p)] ?? 0
    if (best.length === top && sum <= best[top - 1][1]) continue
    const at = best.findIndex((b) => sum > b[1])
    best.splice(at < 0 ? best.length : at, 0, [number, sum])
    if (best.length > top) best.pop()
  }
  return best.map(([n]) => n)
}
export interface Found {
  number: number
  hits: number
  each: Record<string, number> // wanted notable -> how many passives become it
}
/** The numbers that give the most of the wanted notables, best first; `alive` stops it early. */
export async function findNumbers(by: Faction, socket: number, passives: number[], want: string[], top: number, alive: () => boolean): Promise<Found[]> {
  const kind = TIMELESS[by]
  const wanted = new Set(want)
  const best: Found[] = []
  if (!known(socket) || !wanted.size || !passives.length) return best
  let rest = performance.now()
  for (let number = kind.min; number <= kind.max; number++) {
    if (performance.now() - rest > 12) {
      await new Promise((r) => setTimeout(r)) // the window keeps moving
      if (!alive()) return []
      rest = performance.now()
    }
    const hid = hidden(by, number, socket)
    const each: Record<string, number> = {}
    let hits = 0
    for (const p of passives) {
      const id = pick(by, hid, p)
      if (!wanted.has(id)) continue
      hits++
      each[id] = (each[id] ?? 0) + 1
    }
    if (!hits) continue
    // more hits first, then more different ones, then the lower number
    const kinds = Object.keys(each).length
    const better = (b: Found) => hits > b.hits || (hits === b.hits && kinds > Object.keys(b.each).length)
    if (best.length === top && !better(best[top - 1])) continue
    const at = best.findIndex(better)
    best.splice(at < 0 ? best.length : at, 0, { number, hits, each })
    if (best.length > top) best.pop()
  }
  return best
}
