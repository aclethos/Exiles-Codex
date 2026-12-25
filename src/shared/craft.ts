// Crafting: which modifiers an item can roll, how likely each is, and what each currency does to it.
// The rules come from the game's own item texts. The weights are the community's estimates (poe2db.tw):
// the game doesn't publish them, so every weight carries how sure it is (see Grade).

export type Side = 'P' | 'S'
export type Rarity = 'Normal' | 'Magic' | 'Rare'
/** 0 measured, 1 borrowed from the same modifier on a similar item, 2 nobody has measured it */
export type Grade = 0 | 1 | 2

/** data.json, as made by craftdata.py */
export interface CraftFile {
  from: string
  date: string
  families: string[]
  /** name, side, level, families, lines, tags */
  mods: [string, Side, number, number[], string[], string[]][]
  types: Record<string, { rows: [number, number, Grade][]; special: Record<string, number[]>; essences: [number, string, 0 | 1][]; bases: [string, number][] }>
}

export interface CMod {
  name: string
  side: Side
  lvl: number
  fams: number[]
  lines: string[]
  tags: string[]
  /** the same modifier at every tier shares this: its side and its text without the numbers */
  key: string
}
export interface Row { mod: CMod; w: number; grade: Grade }
/** One modifier with its tiers, best first. */
export interface Group { key: string; side: Side; tiers: Row[] }
export interface Essence { name: string; mod: CMod; removes: boolean }
export interface CType {
  id: string
  title: string
  rows: Row[]
  groups: Group[]
  byKey: Map<string, Group>
  /** modifiers only other sources give (desecration, Bloodmarks…), so a pasted item can be read */
  special: { from: string; mod: CMod }[]
  essences: Essence[]
  bases: { name: string; level: number }[]
  /** nobody has measured this item type at all: every tier counts the same */
  equal: boolean
}

export interface ItemMod {
  side: Side
  fams: number[]
  lvl: number
  key: string
  name: string
  lines: string[]
  /** where it comes from when it isn't an ordinary modifier */
  from?: string
  fractured?: boolean
  /** the text didn't fit any tier exactly, this is the nearest */
  near?: boolean
  /** read from the text but not known: it only takes up a place */
  unknown?: boolean
}
export interface CItem { type: string; base: string; rarity: Rarity; ilvl: number; corrupted?: boolean; mods: ItemMod[] }
/** A modifier the player is after, at this level or better. */
export interface Want { key: string; lvl: number }

const NUM = /\((-?[\d.]+)-(-?[\d.]+)\)|\d+(?:\.\d+)?/g
export const template = (line: string): string => line.replace(NUM, '#')
const keyOf = (side: Side, lines: string[]): string => `${side}|${lines.map(template).join('\n')}`
/** the [low, high] of every number in a line */
const spans = (line: string): [number, number][] =>
  [...line.matchAll(NUM)].map((m) => {
    if (m[1] === undefined) return [Number(m[0]), Number(m[0])]
    const a = Number(m[1]), b = Number(m[2])
    return a <= b ? [a, b] : [b, a]
  })

const ATTRS: Record<string, string> = { str: 'Str', dex: 'Dex', int: 'Int' }
function titleOf(id: string): string {
  const m = /^(Body_Armours|Helmets|Gloves|Boots)_(.+)$/.exec(id)
  if (!m) return id.replace(/_/g, ' ')
  return `${m[1].replace('_', ' ')} (${m[2].split('_').map((a) => ATTRS[a]).join('/')})`
}

export class CraftBook {
  readonly types = new Map<string, CType>()
  readonly baseType = new Map<string, string>()
  readonly file: CraftFile
  constructor(file: CraftFile) {
    this.file = file
    const mods = file.mods.map(([name, side, lvl, fams, lines, tags]): CMod => ({ name, side, lvl, fams, lines, tags, key: keyOf(side, lines) }))
    for (const [id, t] of Object.entries(file.types)) {
      const rows = t.rows.map(([i, w, grade]): Row => ({ mod: mods[i], w, grade }))
      const byKey = new Map<string, Group>()
      for (const r of rows) {
        const g = byKey.get(r.mod.key)
        if (g) g.tiers.push(r)
        else byKey.set(r.mod.key, { key: r.mod.key, side: r.mod.side, tiers: [r] })
      }
      for (const g of byKey.values()) g.tiers.sort((a, b) => b.mod.lvl - a.mod.lvl)
      this.types.set(id, {
        id,
        title: titleOf(id),
        rows,
        groups: [...byKey.values()],
        byKey,
        special: Object.entries(t.special).flatMap(([from, list]) => list.map((i) => ({ from, mod: mods[i] }))),
        essences: t.essences.map(([i, name, removes]) => ({ name, mod: mods[i], removes: Boolean(removes) })),
        bases: t.bases.map(([name, level]) => ({ name, level })),
        equal: rows.every((r) => r.grade === 2)
      })
      for (const [name] of t.bases) this.baseType.set(name, id)
    }
  }
}

// ---------------------------------------------------------------- what an item can hold

const isJewel = (t: string): boolean => /(Diamond|Emerald|Ruby|Sapphire)$/.test(t)
/** Flasks and charms are never rare. */
export const canBeRare = (t: string): boolean => !/_Flasks$|^Charms$/.test(t)
/** Most prefixes (and most suffixes) at this rarity. */
export const limit = (type: string, rarity: Rarity): number => (rarity === 'Rare' ? (isJewel(type) ? 2 : 3) : rarity === 'Magic' ? 1 : 0)
export const open = (it: CItem, side: Side): number => Math.max(0, limit(it.type, it.rarity) - it.mods.filter((m) => m.side === side).length)

export interface PoolOpts { min?: number; side?: Side }

/** Every modifier tier that could be added to the item now. An item holds one modifier per family.
 *  Greater and Perfect orbs have a lowest modifier level, except for a modifier that has no tier that high. */
export function pool(t: CType, it: CItem, { min = 0, side }: PoolOpts = {}): Row[] {
  const taken = new Set(it.mods.flatMap((m) => m.fams))
  const room = { P: open(it, 'P') > 0 && side !== 'S', S: open(it, 'S') > 0 && side !== 'P' }
  const out: Row[] = []
  for (const g of t.groups) {
    if (!room[g.side]) continue
    const can = g.tiers.filter((r) => r.mod.lvl <= it.ilvl && !r.mod.fams.some((f) => taken.has(f)))
    const high = min ? can.filter((r) => r.mod.lvl >= min) : can
    out.push(...(high.length ? high : can))
  }
  return out
}
export const total = (rows: Row[]): number => rows.reduce((n, r) => n + r.w, 0)

// ---------------------------------------------------------------- currencies

export type OrbTier = '' | 'Greater' | 'Perfect'
export interface Method {
  id: string
  name: string
  /** an omen used with it */
  omen?: string
  kind: 'add' | 'swap' | 'remove' | 'lock' | 'essence'
  /** what one use costs, by item name */
  uses: string[]
  from: Rarity[]
  to?: Rarity
  /** lowest modifier level, which is also the lowest item level it works on */
  min: number
  /** the item starts over (Alchemy) */
  fresh?: boolean
  removes?: { side?: Side; lowest?: boolean }
  adds?: { n: number; side?: Side }
  essence?: Essence
}

const LOW = { '': 0, Greater: 44, Perfect: 70 }
const HIGH = { '': 0, Greater: 35, Perfect: 50 }
const nm = (tier: OrbTier, orb: string): string => (tier ? `${tier} ${orb}` : orb)

/** What can be used, for one grade of orb. */
export function methods(tier: OrbTier): Method[] {
  const exalt = nm(tier, 'Exalted Orb'), chaos = nm(tier, 'Chaos Orb'), annul = 'Orb of Annulment'
  const ex = (id: string, omens: string[], adds: { n: number; side?: Side }): Method => ({ id, name: exalt, omen: omens.join(' + ') || undefined, kind: 'add', uses: [exalt, ...omens], from: ['Rare'], min: HIGH[tier], adds })
  const ch = (id: string, omen: string | undefined, removes: { side?: Side; lowest?: boolean }): Method => ({ id, name: chaos, omen, kind: 'swap', uses: omen ? [chaos, omen] : [chaos], from: ['Rare'], min: HIGH[tier], removes, adds: { n: 1 } })
  const an = (id: string, omen: string | undefined, side?: Side): Method => ({ id, name: annul, omen, kind: 'remove', uses: omen ? [annul, omen] : [annul], from: ['Magic', 'Rare'], min: 0, removes: { side } })
  const G = 'Omen of Greater Exaltation', SE = 'Omen of Sinistral Exaltation', DE = 'Omen of Dextral Exaltation'
  return [
    { id: 'transmute', name: nm(tier, 'Orb of Transmutation'), kind: 'add', uses: [nm(tier, 'Orb of Transmutation')], from: ['Normal'], to: 'Magic', min: LOW[tier], adds: { n: 1 } },
    { id: 'augment', name: nm(tier, 'Orb of Augmentation'), kind: 'add', uses: [nm(tier, 'Orb of Augmentation')], from: ['Magic'], min: LOW[tier], adds: { n: 1 } },
    { id: 'alchemy', name: 'Orb of Alchemy', kind: 'add', uses: ['Orb of Alchemy'], from: ['Normal', 'Magic'], to: 'Rare', min: 0, fresh: true, adds: { n: 4 } },
    { id: 'regal', name: nm(tier, 'Regal Orb'), kind: 'add', uses: [nm(tier, 'Regal Orb')], from: ['Magic'], to: 'Rare', min: HIGH[tier], adds: { n: 1 } },
    ex('exalt', [], { n: 1 }),
    ex('exalt-p', [SE], { n: 1, side: 'P' }),
    ex('exalt-s', [DE], { n: 1, side: 'S' }),
    ex('exalt2', [G], { n: 2 }),
    ex('exalt2-p', [G, SE], { n: 2, side: 'P' }),
    ex('exalt2-s', [G, DE], { n: 2, side: 'S' }),
    ch('chaos', undefined, {}),
    ch('chaos-p', 'Omen of Sinistral Erasure', { side: 'P' }),
    ch('chaos-s', 'Omen of Dextral Erasure', { side: 'S' }),
    ch('chaos-low', 'Omen of Whittling', { lowest: true }),
    an('annul', undefined),
    an('annul-p', 'Omen of Sinistral Annulment', 'P'),
    an('annul-s', 'Omen of Dextral Annulment', 'S'),
    { id: 'fracture', name: 'Fracturing Orb', kind: 'lock', uses: ['Fracturing Orb'], from: ['Rare'], min: 0 }
  ]
}

/** Essences and Alloys for this item type, as methods. */
export function essenceMethods(t: CType): Method[] {
  return t.essences.flatMap((e): Method[] => {
    const one: Method = { id: `ess|${e.name}|${e.mod.key}`, name: e.name, kind: 'essence', uses: [e.name], from: [e.removes ? 'Rare' : 'Magic'], to: 'Rare', min: 0, essence: e, removes: e.removes ? {} : undefined }
    if (!e.removes) return [one]
    const omen = (o: string, side: Side): Method => ({ ...one, id: `${one.id}|${side}`, omen: o, uses: [e.name, o], removes: { side } })
    return [one, omen('Omen of Sinistral Crystallisation', 'P'), omen('Omen of Dextral Crystallisation', 'S')]
  })
}

/** The modifiers a use could take away, each as likely as the others. */
export function removable(it: CItem, m: Method): number[] {
  if (!m.removes) return []
  let at = it.mods.map((_, i) => i).filter((i) => !it.mods[i].fractured && (!m.removes!.side || it.mods[i].side === m.removes!.side))
  if (m.removes.lowest && at.length) {
    const low = Math.min(...at.map((i) => it.mods[i].lvl))
    at = at.filter((i) => it.mods[i].lvl === low)
  }
  if (m.essence) {
    // the guaranteed modifier needs a place on its side, and no other of its family
    const e = m.essence.mod
    at = at.filter((i) => {
      const left = without(it, i)
      return open(left, e.side) > 0 && !left.mods.some((x) => x.fams.some((f) => e.fams.includes(f)))
    })
  }
  return at
}

const without = (it: CItem, i: number): CItem => ({ ...it, mods: it.mods.filter((_, j) => j !== i) })
const startOf = (it: CItem, m: Method): CItem => ({ ...it, rarity: m.to ?? it.rarity, mods: m.fresh ? [] : it.mods })

/** Why it can't be used on this item, or null when it can. */
export function blocked(t: CType, it: CItem, m: Method): string | null {
  if (it.corrupted) return 'Corrupted items can’t be crafted'
  if (!m.from.includes(it.rarity)) return `Needs a ${m.from.join(' or ').toLowerCase()} item`
  if (m.to === 'Rare' && !canBeRare(it.type)) return 'This item can’t be rare'
  if (it.ilvl < m.min) return `Needs item level ${m.min}`
  if (m.kind === 'lock') {
    if (it.mods.some((x) => x.fractured)) return 'Already has a fractured modifier'
    return it.mods.filter((x) => x.from !== 'desecrated').length < 4 ? 'Needs 4 modifiers' : null
  }
  if (m.essence && !m.essence.removes) {
    const e = m.essence.mod
    if (it.mods.some((x) => x.fams.some((f) => e.fams.includes(f)))) return 'Already has this kind of modifier'
    return null
  }
  if (m.removes && !removable(it, m).length) return m.essence ? 'No place for its modifier' : m.removes.side ? `No ${m.removes.side === 'P' ? 'prefix' : 'suffix'} to remove` : 'Nothing to remove'
  if (m.adds && !m.removes) {
    const s = startOf(it, m)
    const room = m.adds.side ? open(s, m.adds.side) : open(s, 'P') + open(s, 'S')
    if (room < m.adds.n) return m.adds.n > 1 ? `Needs ${m.adds.n} open ${m.adds.side === 'P' ? 'prefixes' : m.adds.side === 'S' ? 'suffixes' : 'places'}` : `No open ${m.adds.side === 'P' ? 'prefix' : m.adds.side === 'S' ? 'suffix' : 'place'}`
    if (!pool(t, s, { min: m.min, side: m.adds.side }).length) return 'Nothing can roll'
  }
  return null
}

// ---------------------------------------------------------------- odds

export interface Odds {
  /** at least one modifier you're after lands (or, for removing, an unwanted one goes) */
  hit: number
  /** everything you're after is on the item afterwards */
  all: number
  /** one you're after and already have is lost */
  lose: number
  /** worked out by many trial rolls instead of exactly */
  about?: boolean
}

export const has = (it: CItem, w: Want): boolean => it.mods.some((m) => m.key === w.key && m.lvl >= w.lvl)
const meets = (m: { key: string; lvl: number }, w: Want): boolean => m.key === w.key && m.lvl >= w.lvl
const asItem = (m: CMod, extra: Partial<ItemMod> = {}): ItemMod => ({ side: m.side, fams: m.fams, lvl: m.lvl, key: m.key, name: m.name, lines: m.lines, ...extra })

/** Exact chance over n added modifiers: [at least one of `miss` lands, all of them do]. */
function addOdds(t: CType, it: CItem, n: number, o: PoolOpts, miss: Want[]): [number, number] {
  const rows = pool(t, it, o)
  const sum = total(rows)
  if (!n || !sum) return [0, miss.length ? 0 : 1]
  let hit = 0, all = 0
  // tiers of one modifier that count the same lead to the same next step, so they're worked out once
  const seen = new Map<string, [number, number]>()
  for (const r of rows) {
    const p = r.w / sum
    const left = miss.filter((w) => !meets(r.mod, w))
    const got = left.length < miss.length
    if (n === 1) {
      if (got) hit += p
      if (!left.length) all += p
      continue
    }
    const id = `${r.mod.fams}|${r.mod.side}|${left.length}|${r.mod.key}`
    let next = seen.get(id)
    if (!next) seen.set(id, (next = addOdds(t, { ...it, mods: [...it.mods, asItem(r.mod)] }, n - 1, o, left)))
    hit += p * (got ? 1 : next[0])
    all += p * next[1]
  }
  return [hit, all]
}

/** Small repeatable random numbers, so the same item always shows the same odds. */
export function rng(seed = 1): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let x = Math.imul(s ^ (s >>> 15), 1 | s)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/** The same by trial, for many modifiers at once (Alchemy, filling every open place). */
export function trialOdds(t: CType, it: CItem, n: number, o: PoolOpts, miss: Want[], trials = 60000, rand = rng(7)): [number, number] {
  const rows = pool(t, it, o)
  if (!rows.length) return [0, miss.length ? 0 : 1]
  const cum: number[] = []
  let sum = 0
  for (const r of rows) cum.push((sum += r.w))
  const most = { P: open(it, 'P'), S: open(it, 'S') }
  let hits = 0, alls = 0
  for (let k = 0; k < trials; k++) {
    const used: number[] = []
    const room = { P: o.side === 'S' ? 0 : most.P, S: o.side === 'P' ? 0 : most.S }
    let got = 0, added = 0
    // rolling again when the pick no longer fits gives the same odds as leaving it out of the pool
    for (let tries = 0; added < n && room.P + room.S > 0 && tries < 400; tries++) {
      const x = rand() * sum
      let lo = 0, hi = cum.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (cum[mid] > x) hi = mid
        else lo = mid + 1
      }
      const m = rows[lo].mod
      if (!room[m.side] || m.fams.some((f) => used.includes(f))) continue
      used.push(...m.fams)
      room[m.side]--
      added++
      if (miss.some((w) => meets(m, w))) got++
    }
    if (got) hits++
    if (got === miss.length) alls++
  }
  return [hits / trials, alls / trials]
}

/** The chance one use does what you want. Only call it when blocked() is null. */
export function odds(t: CType, it: CItem, m: Method, wants: Want[]): Odds {
  const own = wants.filter((w) => has(it, w))
  const kept = (i: number): boolean => own.some((w) => meets(it.mods[i], w))
  if (m.kind === 'lock') {
    const at = it.mods.map((_, i) => i).filter((i) => it.mods[i].from !== 'desecrated')
    const p = at.filter(kept).length / at.length
    return { hit: p, all: p, lose: 0 }
  }
  if (m.kind === 'remove') {
    const at = removable(it, m)
    const lose = at.filter(kept).length / at.length
    return { hit: 1 - lose, all: own.length === wants.length ? 1 - lose : 0, lose }
  }
  const s = startOf(it, m)
  const gone = m.removes ? removable(s, m) : null
  const states = gone ? gone.map((i) => without(s, i)) : [s]
  const lose = gone ? gone.filter(kept).length / gone.length : m.fresh && own.length ? 1 : 0
  // landing again what was just knocked off only gets you back to where you were, so it isn't a hit
  const aim = m.fresh ? wants : wants.filter((w) => !own.includes(w))
  let hit = 0, all = 0
  const opts = { min: m.min, side: m.adds?.side }
  for (const st of states) {
    const miss = wants.filter((w) => !has(st, w))
    if (m.essence) {
      if (aim.some((w) => meets(m.essence!.mod, w))) hit += 1 / states.length
      if (miss.every((w) => meets(m.essence!.mod, w))) all += 1 / states.length
      continue
    }
    const n = m.adds!.n
    const [h, a] = n > 2 ? trialOdds(t, st, n, opts, miss) : addOdds(t, st, n, opts, miss)
    hit += (miss.length === aim.length ? h : addOdds(t, st, n, opts, aim)[0]) / states.length
    all += a / states.length
  }
  return { hit, all, lose, ...(m.adds && m.adds.n > 2 ? { about: true } : {}) }
}

/** Use exalts until the item is full: the chance of one wanted modifier, and of all of them. */
export function fillOdds(t: CType, it: CItem, min: number, wants: Want[]): { n: number; hit: number; all: number; about: boolean } {
  const n = open(it, 'P') + open(it, 'S')
  const miss = wants.filter((w) => !has(it, w))
  const [hit, all] = n > 2 ? trialOdds(t, it, n, { min }, miss) : addOdds(t, it, n, { min }, miss)
  return { n, hit, all, about: n > 2 }
}

// ---------------------------------------------------------------- the practice bench

const roll = (line: string, rand: () => number): string =>
  line.replace(NUM, (all, a, b) => {
    if (a === undefined) return all
    const lo = Number(a), hi = Number(b)
    const places = Math.max(0, ...[a, b].map((x) => (x.split('.')[1] ?? '').length))
    const f = 10 ** places
    return ((Math.round(lo * f) + Math.floor(rand() * (Math.abs(Math.round(hi * f) - Math.round(lo * f)) + 1)) * (hi < lo ? -1 : 1)) / f).toFixed(places)
  })
const rolled = (m: CMod, rand: () => number, from?: string): ItemMod => asItem(m, { lines: m.lines.map((l) => roll(l, rand)), ...(from ? { from } : {}) })

export interface Used { item: CItem; added: ItemMod[]; removed: ItemMod[] }

/** Use it once on the item. Only call it when blocked() is null. */
export function use(t: CType, it: CItem, m: Method, rand: () => number = Math.random): Used {
  if (m.kind === 'lock') {
    const at = it.mods.map((_, i) => i).filter((i) => it.mods[i].from !== 'desecrated')
    const pick = at[Math.floor(rand() * at.length)]
    return { item: { ...it, mods: it.mods.map((x, i) => (i === pick ? { ...x, fractured: true } : x)) }, added: [], removed: [] }
  }
  let item = startOf(it, m)
  const removed: ItemMod[] = m.fresh ? [...it.mods] : []
  const added: ItemMod[] = []
  if (m.removes) {
    const at = removable(item, m)
    const i = at[Math.floor(rand() * at.length)]
    removed.push(item.mods[i])
    item = without(item, i)
  }
  if (m.essence) added.push(rolled(m.essence.mod, rand, 'essence'))
  else
    for (let k = 0; k < (m.adds?.n ?? 0); k++) {
      const rows = pool(t, { ...item, mods: [...item.mods, ...added] }, { min: m.min, side: m.adds!.side })
      let x = rand() * total(rows)
      const r = rows.find((q) => (x -= q.w) < 0) ?? rows[rows.length - 1]
      if (!r) break
      added.push(rolled(r.mod, rand))
    }
  return { item: { ...item, mods: [...item.mods, ...added] }, added, removed }
}

// ---------------------------------------------------------------- reading a copied item

interface Line { text: string; tpl: string; vals: number[] }
interface Cand { mod: CMod; from?: string; w: number }

const TAGS = /\s*\((augmented|fractured|desecrated|crafted|implicit|rune|enchant|bonded|corrupted|mutated)\)\s*$/i
const NOT_MODS = /^(Corrupted|Mirrored|Unidentified|Split|Fractured Item|Sanctified|Twice Corrupted|Note:|Requires|Requirements|Sockets:|Place into|Right click|Can only be|Item Level:|Quality|--)/i

const readLine = (text: string): Line => ({ text, tpl: template(text), vals: [...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])) })

/** Which modifiers add up to these lines. The game merges equal lines of two modifiers into one, so a
 *  line may be a sum. Prefers the fewest modifiers, then the likeliest ones. */
function solve(lines: Line[], cands: Cand[], most: number, name: string): Cand[] | null {
  const at = new Map(lines.map((l, i) => [l.tpl, i]))
  const usable = cands.flatMap((c) => {
    const ix = c.mod.lines.map((l) => at.get(template(l)))
    if (ix.some((i) => i === undefined)) return []
    const sp = c.mod.lines.map(spans)
    // it can't give more than the line shows
    if (sp.some((s, k) => s.some(([lo], v) => lo > lines[ix[k]!].vals[v]))) return []
    return [{ c, ix: ix as number[], sp }]
  })
  const byLine = lines.map((_, i) => usable.filter((u) => u.ix.includes(i)))
  const sum = lines.map((l) => l.vals.map(() => [0, 0]))
  const covered = lines.map(() => 0)
  const used: typeof usable = []
  let best: { score: number; list: Cand[] } | null = null
  let steps = 0
  const go = (): void => {
    if (++steps > 60000) return
    if (best && used.length > best.list.length) return
    let i = -1
    for (let k = 0; k < lines.length; k++) {
      if (sum[k].some(([lo], v) => lo > lines[k].vals[v] + 1e-6)) return
      if (i < 0 && (!covered[k] || sum[k].some(([, hi], v) => hi < lines[k].vals[v] - 1e-6))) i = k
    }
    if (i < 0) {
      // the item's own name gives away a magic item's modifiers
      const score = -used.length * 1000 + used.reduce((n, u) => n + Math.log(u.c.w || 0.01) + (u.c.mod.name && name.includes(u.c.mod.name) ? 500 : 0), 0)
      if (!best || used.length < best.list.length || score > best.score) best = { score, list: used.map((u) => u.c) }
      return
    }
    for (const u of byLine[i]) {
      if (used.filter((x) => x.c.mod.side === u.c.mod.side).length >= most) continue
      if (used.some((x) => x.c.mod.fams.some((f) => u.c.mod.fams.includes(f)))) continue
      const add = (s: number): void => u.ix.forEach((k, n) => { covered[k] += s; u.sp[n].forEach(([lo, hi], v) => { sum[k][v][0] += s * lo; sum[k][v][1] += s * hi }) })
      add(1)
      used.push(u)
      go()
      used.pop()
      add(-1)
    }
  }
  go()
  return (best as { list: Cand[] } | null)?.list ?? null
}

export type ReadResult = { ok: true; item: CItem; name: string } | { ok: false; why: string }

/** Read the text the game copies with Ctrl+C (or Ctrl+Alt+C, which also names each modifier). */
export function readItem(book: CraftBook, raw: string): ReadResult {
  const text = raw.replace(/\r/g, '').trim()
  if (!/^(Item Class|Rarity):/m.test(text)) return { ok: false, why: 'Copy an item first: hover it in game and press Ctrl+C (or your controller’s copy button), then Paste.' }
  const parts = text.split(/\n-{4,}\n/).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean))
  const rarity = /^Rarity: (.+)$/m.exec(text)?.[1].trim() ?? 'Normal'
  if (rarity === 'Unique') return { ok: false, why: 'Uniques can’t be crafted this way. Paste a normal, magic or rare item.' }
  const names = parts[0].filter((l) => !/^(Item Class|Rarity):/.test(l))
  const last = names[names.length - 1] ?? ''
  const base = book.baseType.has(last) ? last : [...book.baseType.keys()].filter((b) => last.includes(b)).sort((a, b) => b.length - a.length)[0]
  if (!base || !['Normal', 'Magic', 'Rare'].includes(rarity)) return { ok: false, why: `There’s no crafting data for ${last || 'this item'}. Weapons, armour, jewellery, jewels, flasks and charms work.` }
  const type = book.types.get(book.baseType.get(base)!)!
  const ilvl = Number(/^Item Level: (\d+)/m.exec(text)?.[1] ?? 82)
  const it: CItem = { type: type.id, base, rarity: rarity as Rarity, ilvl, corrupted: /^(Twice )?Corrupted$/m.test(text) || undefined, mods: [] }
  if (rarity === 'Normal') return { ok: true, item: it, name: base }

  const cands: Cand[] = [
    ...type.rows.filter((r) => r.mod.lvl <= ilvl).map((r) => ({ mod: r.mod, w: r.w })),
    ...type.essences.map((e) => ({ mod: e.mod, from: 'essence', w: 0 })),
    ...type.special.map((s) => ({ mod: s.mod, from: s.from, w: 0 }))
  ]
  const from = parts.findIndex((p) => p.some((l) => /^Item Level:/.test(l)))
  const body = parts.slice(from < 0 ? 1 : from + 1).flat()
  const most = limit(type.id, it.rarity)
  const make = (c: Cand, lines: string[], extra: Partial<ItemMod> = {}): ItemMod => asItem(c.mod, { lines, ...(c.from ? { from: c.from } : {}), ...extra })

  if (body.some((l) => /^\{.*(Prefix|Suffix) Modifier/.test(l))) {
    // Ctrl+Alt+C: every modifier has its own heading
    interface Head { side: Side; name: string; fractured: boolean; from?: string; lines: string[] }
    let head: Head | null = null
    const heads: Head[] = []
    for (const l of body) {
      const m = /^\{\s*(.*?)(Prefix|Suffix) Modifier(?:\s+"(.*?)")?/.exec(l)
      if (m) heads.push((head = { side: m[2] === 'Prefix' ? 'P' : 'S', name: m[3] ?? '', fractured: /fractured/i.test(m[1]), from: /desecrated/i.test(m[1]) ? 'desecrated' : undefined, lines: [] }))
      else if (l.startsWith('{') || NOT_MODS.test(l)) head = null
      else if (head && !/^\(.*\)$/.test(l)) {
        const fr = /\(fractured\)/i.test(l)
        head.fractured ||= fr
        head.lines.push(l.replace(/(\d)\(-?[\d.]+--?[\d.]+\)/g, '$1').replace(/\s+[—–-]+\s*Unscalable Value$/i, '').replace(TAGS, ''))
      }
    }
    for (const h of heads) {
      const key = keyOf(h.side, h.lines)
      const vals = h.lines.map((l) => readLine(l).vals)
      const inside = (c: Cand): boolean => c.mod.lines.every((l, i) => spans(l).every(([lo, hi], v) => vals[i]?.[v] >= lo && vals[i][v] <= hi))
      const same = cands.filter((c) => c.mod.key === key)
      const c = same.find((x) => x.mod.name === h.name && inside(x)) ?? same.find((x) => x.mod.name === h.name) ?? same.find(inside)
      const extra = { ...(h.fractured ? { fractured: true } : {}), ...(h.from ? { from: h.from } : {}) }
      it.mods.push(c ? make(c, h.lines, extra) : { side: h.side, fams: [], lvl: 1, key: '', name: h.name, lines: h.lines, unknown: true, ...extra })
    }
    return { ok: true, item: it, name: names[0] }
  }

  const known = new Set(cands.flatMap((c) => c.mod.lines.map(template)))
  const lines: Line[] = []
  const odd: Line[] = []
  const flags = new Map<string, { fractured?: boolean; from?: string }>()
  for (const l of body) {
    const tag = TAGS.exec(l)?.[1].toLowerCase()
    if (NOT_MODS.test(l) || ['implicit', 'rune', 'enchant', 'bonded', 'corrupted'].includes(tag ?? '')) continue
    const line = readLine(l.replace(TAGS, ''))
    if (tag === 'fractured') flags.set(line.tpl, { fractured: true })
    if (tag === 'desecrated') flags.set(line.tpl, { from: 'desecrated' })
    if (known.has(line.tpl)) lines.push(line)
    else if (tag || line.vals.length) odd.push(line)
  }
  const flag = (c: CMod): Partial<ItemMod> => Object.assign({}, ...c.lines.map((l) => flags.get(template(l)) ?? {}))
  const got = lines.length ? solve(lines, cands, most, last) : []
  if (got) {
    const left = new Map(lines.map((l) => [l.tpl, l]))
    for (const c of got) {
      // a line two modifiers share is shown as each one's range
      const alone = (tpl: string): boolean => got.filter((x) => x.mod.lines.some((l) => template(l) === tpl)).length === 1
      it.mods.push(make(c, c.mod.lines.map((l) => (alone(template(l)) ? left.get(template(l))!.text : l)), flag(c.mod)))
    }
  } else {
    // nothing adds up (catalysts and other boosts change the numbers): take the nearest tier of each line
    const taken = new Set<number>()
    for (const l of lines) {
      const far = (c: Cand): number => Math.min(...c.mod.lines.filter((x) => template(x) === l.tpl).map((x) => spans(x).reduce((n, [lo, hi], v) => n + Math.max(0, lo - l.vals[v], l.vals[v] - hi), 0)))
      const c = cands.filter((x) => x.mod.lines.length === 1 && template(x.mod.lines[0]) === l.tpl && !x.mod.fams.some((f) => taken.has(f))).sort((a, b) => far(a) - far(b) || b.w - a.w)[0]
      if (!c) { odd.push(l); continue }
      c.mod.fams.forEach((f) => taken.add(f))
      it.mods.push(make(c, [l.text], { ...flag(c.mod), ...(far(c) > 0 ? { near: true } : {}) }))
    }
  }
  for (const l of odd) {
    const side: Side = it.mods.filter((m) => m.side === 'P').length < most ? 'P' : 'S'
    it.mods.push({ side, fams: [], lvl: 1, key: '', name: '', lines: [l.text], unknown: true, ...flags.get(l.tpl) })
  }
  return { ok: true, item: it, name: names[0] }
}

/** An item to start from. */
export const blank = (type: string, base: string, rarity: Rarity, ilvl: number): CItem => ({ type, base, rarity, ilvl, mods: [] })
