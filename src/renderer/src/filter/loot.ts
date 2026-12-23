// Sample loot for the filter preview: a fixed showcase of typical drops, or a random pile that
// fits the chosen area level. Drop chances are rough guesses, only meant to look like real loot.
import type { LootItem } from '../../../shared/filterModel'
import type { ItemBase } from '../../../shared/types'

const GEAR = new Set([
  'Body Armours', 'Helmets', 'Gloves', 'Boots', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'Wands', 'Sceptres',
  'Spears', 'One Hand Maces', 'Two Hand Maces', 'One Hand Swords', 'Two Hand Swords', 'One Hand Axes', 'Two Hand Axes',
  'Daggers', 'Claws', 'Flails', 'Talismans', 'Traps', 'Bucklers', 'Targes', 'Tower Shields', 'Crest Shields', 'Foci',
  'Quivers', 'Rings', 'Amulets', 'Belts'
])

// Common currency, weighted roughly by how often it drops.
const CURRENCY: Record<string, number> = {
  'Scroll of Wisdom': 40,
  'Orb of Transmutation': 22,
  'Orb of Augmentation': 18,
  'Regal Shard': 10,
  'Artificer\'s Shard': 8,
  'Transmutation Shard': 10,
  'Chance Shard': 6,
  'Orb of Alchemy': 6,
  'Regal Orb': 6,
  'Exalted Orb': 5,
  'Artificer\'s Orb': 4,
  'Vaal Orb': 3,
  'Chaos Orb': 3,
  'Orb of Chance': 2,
  'Lesser Jeweller\'s Orb': 3,
  'Greater Jeweller\'s Orb': 1,
  'Gemcutter\'s Prism': 1.2,
  'Glassblower\'s Bauble': 1.5,
  'Blacksmith\'s Whetstone': 5,
  'Armourer\'s Scrap': 5,
  'Arcanist\'s Etcher': 2,
  'Orb of Annulment': 0.4,
  'Divine Orb': 0.25,
  'Greater Exalted Orb': 0.3,
  'Greater Chaos Orb': 0.3,
  'Perfect Exalted Orb': 0.05,
  'Mirror of Kalandra': 0.005
}

let seed = Date.now() % 2147483647
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
function weighted<T>(pairs: [T, number][]): T {
  const total = pairs.reduce((s, [, w]) => s + w, 0)
  let r = rnd() * total
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v
  return pairs[pairs.length - 1][0]
}

export function fromBase(b: ItemBase, extra: Partial<LootItem> = {}): LootItem {
  return {
    base: b.name,
    cls: b.cls,
    rarity: 'Normal',
    ilvl: 1,
    dropLevel: b.drop,
    w: b.w,
    h: b.h,
    armour: b.armour,
    evasion: b.evasion,
    es: b.es,
    identified: true,
    ...extra
  }
}

/** The best (highest drop level) base of a class that can drop at this level. */
function topOf(bases: ItemBase[], cls: string | RegExp, area: number, nameRe?: RegExp): ItemBase | undefined {
  return bases
    .filter((b) => (typeof cls === 'string' ? b.cls === cls : cls.test(b.cls)) && b.drop <= area && (!nameRe || nameRe.test(b.name)))
    .sort((a, b) => b.drop - a.drop)[0]
}

function gear(b: ItemBase, area: number, rarity: LootItem['rarity']): LootItem {
  const unid = rarity !== 'Normal'
  return fromBase(b, {
    rarity,
    ilvl: area,
    identified: !unid,
    unidTier: unid ? 1 + Math.floor(rnd() * 5) : undefined,
    quality: rnd() < 0.12 ? 1 + Math.floor(rnd() * 20) : 0,
    sockets: rnd() < 0.1 ? 1 + Math.floor(rnd() * 2) : 0
  })
}

/** A fixed set of typical drops, so tier changes are easy to compare. */
export function showcase(bases: ItemBase[], area: number): LootItem[] {
  const by = new Map(bases.map((b) => [b.name, b]))
  const out: LootItem[] = []
  const add = (name: string, extra: Partial<LootItem> = {}) => {
    const b = by.get(name)
    if (b) out.push(fromBase(b, { ilvl: area, ...extra }))
  }
  for (const c of ['Divine Orb', 'Exalted Orb', 'Chaos Orb', 'Orb of Annulment', 'Vaal Orb', 'Regal Orb', 'Orb of Alchemy', 'Artificer\'s Orb', 'Orb of Augmentation', 'Orb of Transmutation', 'Scroll of Wisdom', 'Regal Shard'])
    add(c)
  add('Gold', { stack: Math.max(50, area * 25) })
  add('Gold', { stack: Math.max(5, Math.round(area / 2)) })
  if (area >= 65) {
    add('Waystone (Tier 15)', { waystoneTier: 15, rarity: 'Rare' })
    add(`Waystone (Tier ${Math.min(16, Math.max(1, area - 64))})`, { waystoneTier: Math.min(16, Math.max(1, area - 64)) })
  }
  const g = (cls: string, rarity: LootItem['rarity'], re?: RegExp) => {
    const b = topOf(bases, cls, area, re)
    if (b) out.push(gear(b, area, rarity))
  }
  g('Body Armours', 'Rare')
  g('Body Armours', 'Normal')
  g('Boots', 'Magic')
  g('Helmets', 'Normal')
  g('Rings', 'Rare')
  g('Amulets', 'Unique')
  g('Belts', 'Magic')
  g('Quarterstaves', 'Rare')
  const one = (cls: string | RegExp, extra: Partial<LootItem> = {}, re?: RegExp) => {
    const b = topOf(bases, cls, area, re)
    if (b) out.push(fromBase(b, { ilvl: area, ...extra }))
  }
  one('Life Flasks', { rarity: 'Normal' })
  one('Charms', { rarity: 'Magic', identified: false })
  one('Jewels', { rarity: 'Rare', identified: false })
  one(/Uncut Skill Gems|Skill Gems/, { gemLevel: Math.min(20, Math.max(1, Math.round(area / 4))), ilvl: Math.min(20, Math.max(1, Math.round(area / 4))) }, /^Uncut Skill Gem/)
  one('Augment', {}, /Rune$/)
  one('Augment', {}, /Soul Core/)
  one('Stackable Currency', {}, /Essence/)
  one('Omen')
  if (area >= 65) {
    one('Tablet')
    one('Expedition Logbook')
  }
  return out
}

/** A random pile of drops, rough proportions of what an area of this level drops. */
export function randomLoot(bases: ItemBase[], area: number, count = 36): LootItem[] {
  const canDrop = bases.filter((b) => b.drop <= area)
  const by = new Map(canDrop.map((b) => [b.name, b]))
  const currency = Object.entries(CURRENCY).filter(([n]) => by.has(n)) as [string, number][]
  // Gear from the last ~25 levels of bases, like the game favours current bases.
  const gearPool = canDrop.filter((b) => GEAR.has(b.cls))
  const recent = gearPool.filter((b) => b.drop >= area - 25)
  const gearBases = recent.length > 20 ? recent : gearPool
  const of = (re: RegExp, cls?: RegExp) => canDrop.filter((b) => re.test(b.name) && (!cls || cls.test(b.cls)))
  const pools = {
    flask: canDrop.filter((b) => /Flasks|Charms/.test(b.cls)),
    gem: of(/^Uncut (Skill|Support|Spirit) Gem/),
    socket: canDrop.filter((b) => b.cls === 'Augment'),
    waystone: area >= 65 ? of(/^Waystone \(Tier/) : [],
    jewel: canDrop.filter((b) => b.cls === 'Jewels'),
    misc: canDrop.filter((b) => /Omen|Tablet|Map Fragments|Expedition Logbook|Relics/.test(b.cls))
  }
  const kinds: [string, number][] = [
    ['gold', 14],
    ['currency', 22],
    ['gear', 46],
    ['flask', pools.flask.length ? 5 : 0],
    ['gem', pools.gem.length ? 4 : 0],
    ['socket', pools.socket.length ? 3 : 0],
    ['waystone', pools.waystone.length ? 4 : 0],
    ['jewel', pools.jewel.length ? 1 : 0],
    ['misc', pools.misc.length ? 1.2 : 0]
  ]
  const out: LootItem[] = []
  for (let i = 0; i < count; i++) {
    const kind = weighted(kinds)
    if (kind === 'gold' && by.has('Gold')) out.push(fromBase(by.get('Gold')!, { ilvl: area, stack: Math.max(1, Math.round(area * (1 + rnd() * 30))) }))
    else if (kind === 'currency' && currency.length) out.push(fromBase(by.get(weighted(currency))!, { ilvl: area, stack: rnd() < 0.1 ? 2 + Math.floor(rnd() * 4) : 1 }))
    else if (kind === 'gear' && gearBases.length) out.push(gear(pick(gearBases), area, weighted([['Normal', 45], ['Magic', 38], ['Rare', 15], ['Unique', 2]] as [LootItem['rarity'], number][])))
    else if (kind === 'gem') {
      const lvl = Math.min(20, Math.max(1, Math.round(area / 4 + rnd() * 3 - 1)))
      out.push(fromBase(pick(pools.gem), { ilvl: lvl, gemLevel: lvl }))
    } else if (kind === 'waystone') {
      const b = pick(pools.waystone)
      const t = Number(b.name.match(/\d+/)?.[0] ?? 1)
      out.push(fromBase(b, { ilvl: area, waystoneTier: t, rarity: weighted([['Normal', 5], ['Magic', 3], ['Rare', 2]] as [LootItem['rarity'], number][]) }))
    } else if (kind in pools && pools[kind as keyof typeof pools].length) {
      const b = pick(pools[kind as keyof typeof pools])
      const r: LootItem['rarity'] = /Flasks|Charms|Jewels/.test(b.cls) ? weighted([['Normal', 5], ['Magic', 4], ['Rare', b.cls === 'Jewels' ? 3 : 0]] as [LootItem['rarity'], number][]) : 'Normal'
      out.push(fromBase(b, { ilvl: area, rarity: r, identified: r === 'Normal' }))
    }
  }
  return out
}

/** One drop of a base, as it would most likely fall in an area of this level. */
export function dropOf(b: ItemBase, area: number): LootItem {
  const tier = Number(b.name.match(/^Waystone \(Tier (\d+)\)/)?.[1] ?? 0)
  if (GEAR.has(b.cls)) return fromBase(b, { ilvl: area, rarity: 'Rare', identified: false, unidTier: 1 })
  if (/^Uncut .* Gem/.test(b.name)) return fromBase(b, { ilvl: Math.min(20, Math.max(1, Math.round(area / 4))), gemLevel: Math.min(20, Math.max(1, Math.round(area / 4))) })
  return fromBase(b, { ilvl: area, ...(tier ? { waystoneTier: tier } : {}), ...(b.name === 'Gold' ? { stack: area * 25 } : {}) })
}

/** What the label says: stack size for currency, the base otherwise (names are hidden until identified). */
export function labelText(it: LootItem): string {
  if (it.base === 'Gold') return `${it.stack ?? 1} Gold`
  const stack = it.stack && it.stack > 1 ? `${it.stack}x ` : ''
  const q = it.quality && it.rarity !== 'Unique' && it.cls !== 'Stackable Currency' ? 'Superior ' : ''
  if (it.name && it.identified) return it.name
  return stack + q + it.base
}
