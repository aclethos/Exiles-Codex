// How the filter editor lays a filter out: which tab a section goes on, which rules together make up
// a set of tiers (the same conditions, each with its own list of items), and moving items between them.
import { BOOL_CONDS, STRING_CONDS, makeLine, touch, type FBlock, type FLine, type FilterDoc } from './filterModel'

// ---------------------------------------------------------------- tabs and sections

export const TABS = ['Currency', 'Uniques', 'Gear', 'Gems', 'Endgame', 'Leveling', 'Other'] as const
export type Tab = (typeof TABS)[number]
/** Checked in order: the first that fits a section's title wins. */
const TAB_RULES: [Tab, RegExp][] = [
  ['Leveling', /level(l)?ing|campaign|\bact\s?\d/i],
  ['Uniques', /unique/i],
  ['Endgame', /endgame|waystone|map|tablet|fragment|relic|logbook|expedition|breach|ritual|delirium|pinnacle|\bkeys?\b|trial|sekhema/i],
  ['Currency', /currenc|gold|essence|omen|catalyst|shard|stack/i],
  ['Gems', /\bgems?\b|socketable|rune|soul core|uncut/i],
  ['Gear', /gear|rare|magic|normal|craft|bases?\b|exotic|exceptional|flask|charm|jewel|identified|\bmods?\b|decorator|hide layer|untiered|salvag|armou?r|weapon|item/i]
]
export const tabOf = (section: string): Tab => TAB_RULES.find(([, re]) => re.test(section))?.[0] ?? 'Other'

/** "Currency - Regular Currency Tiering" on the Currency tab reads as "Regular Currency Tiering". */
function shortName(section: string, tab: Tab): string {
  const m = section.match(new RegExp(`^${tab}\\w*\\s*[-:–]\\s*(.+)$`, 'i'))
  const name = (m ? m[1] : section).replace(/\.$/, '')
  return /[a-z]/.test(name) ? name : name.charAt(0) + name.slice(1).toLowerCase()
}

export interface Part {
  key: string
  tab: Tab
  label: string
  section: string
  sub?: string // set when only this subsection's rules are shown
  rows: Row[]
  count: number
}
export type Row = { tiers: Tier[]; rule?: undefined } | { rule: FBlock; tiers?: undefined }

export interface Tier {
  b: FBlock
  name: string
  items: string[] // without those an earlier tier already takes
  empty: boolean // no items, and commented out until it gets some
}

// ---------------------------------------------------------------- tiers

const baseLine = (b: FBlock): FLine | undefined => {
  const l = b.conds.filter((c) => c.key === 'BaseType')
  return l.length === 1 ? l[0] : undefined
}
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
const lists = (b: FBlock, base: string): boolean => Boolean(baseLine(b)?.op === '==' && baseLine(b)!.values.some((v) => same(v, base)))

/** Rules with the same key differ only in which items they list. Null: not that kind of rule. */
function setKey(b: FBlock): string | null {
  if (b.cont) return null
  const bases = b.conds.filter((c) => c.key === 'BaseType')
  // NeverSink keeps tiers with nothing in them as commented-out rules without a BaseType line
  const spare = Boolean(b.disabled && b.type && b.tier && !bases.length)
  if (!spare && (bases.length !== 1 || bases[0].op !== '==')) return null
  const rest = b.conds.filter((c) => c.key !== 'BaseType').map((c) => `${c.key} ${c.op}${c.count ?? ''} ${[...c.values].sort().join('|')}`)
  return [b.type ?? b.sub ?? '', ...rest.sort()].join('\n')
}

const tagFor = (base: string): string => base.toLowerCase().replace(/[^a-z0-9]+/g, '')
const NAMES: Record<string, string> = { s: 'Jackpot', a: 'Valuable', b: 'Good', c: 'Useful', d: 'Common', e: 'Low', exhide: 'Hidden', multispecialhigh: 'Shared bases, valuable', multispecial: 'Shared bases', earlyleague: 'Early league', hideable: 'Low value', supplymagic: 'Supplies', supplieslow: 'Low supplies', supplylow: 'Low supplies',
  superexoticbases: 'Rarest bases', kalandrabases: 'Kalandra bases', chances: 'Chancing, jackpot', chancea: 'Chancing, valuable', chanceany: 'Chancing, any', jewellers: "Jeweller's orbs", relicminimal: 'Low relics',
  vaultkeysrare: 'Rare vault keys', vaultkeys: 'Vault keys' }
function tierName(b: FBlock, i: number): string {
  const t = b.tier
  if (!t) return b.comment.replace(/[$%!]\S+/g, '').trim().slice(0, 28) || (b.vis === 'Hide' ? 'Hidden' : `Tier ${i + 1}`)
  if (NAMES[t]) return NAMES[t]
  const only = baseLine(b)?.values
  if (only?.length === 1 && tagFor(only[0]) === t) return only[0]
  const n = t.match(/^(?:t|new)(\d+)(.*)$/)
  const words = n ? `${t.startsWith('new') ? 'New tier' : 'Tier'} ${n[1]} ${n[2]}` : t.replace(/[_-]+/g, ' ').replace(/^group(\d+)t(\d+)$/, 'group $1, tier $2').replace(/^jt(\d+)/, 'jewellery tier $1').replace(/(\D)(\d+)/g, '$1 $2').replace(/  +/g, ' ').replace('pseudocrafts', 'crafting bases').replace(/ideallevel$/, ', best level')
  return (words.charAt(0).toUpperCase() + words.slice(1)).trim()
}

/** A section's rules in filter order, with those that make up tiers put together where the first one is. */
export function rowsOf(blocks: FBlock[], tab?: Tab): Row[] {
  const twins = (v: FBlock[]): boolean => {
    const l = v.map((b) => baseLine(b)?.values.join('|')).filter(Boolean)
    return new Set(l).size < l.length // a copied rule: two rules, not two tiers
  }
  // Gear rules sort by rarity, level and size over nearly every base there is: no use as tiers of items
  const gear = tab === 'Gear' || tab === 'Endgame'
  const sets = new Map<string, FBlock[]>()
  for (const b of blocks) {
    const k = setKey(b)
    if (k != null) sets.set(k, [...(sets.get(k) ?? []), b])
  }
  for (const [k, v] of sets) if (v.length < 2 || !v.some((b) => baseLine(b)?.values.length) || twins(v) || (gear && v.some((b) => (baseLine(b)?.values.length ?? 0) > 60))) sets.delete(k)
  const rows: Row[] = []
  const done = new Set<string>()
  for (const b of blocks) {
    const k = setKey(b)
    const set = k != null ? sets.get(k) : undefined
    if (!set) {
      rows.push({ rule: b })
      continue
    }
    if (done.has(k!)) continue
    done.add(k!)
    const taken = new Set<string>()
    rows.push({
      tiers: set.map((x, i) => {
        const all = baseLine(x)?.values ?? []
        const items = all.filter((v) => !taken.has(v.toLowerCase()))
        if (!x.disabled) all.forEach((v) => taken.add(v.toLowerCase()))
        return { b: x, name: tierName(x, i), items, empty: !all.length }
      })
    })
  }
  return rows
}

/** Everything the category tabs show, in filter order. */
export function partsOf(doc: FilterDoc): Part[] {
  const sections = new Map<string, FBlock[]>()
  for (const b of doc.blocks) sections.set(b.section, [...(sections.get(b.section) ?? []), b])
  const parts: Part[] = []
  for (const [section, blocks] of sections) {
    const tab = tabOf(section)
    const add = (label: string, list: FBlock[], sub?: string): void => {
      parts.push({ key: section + '\n' + (sub ?? ''), tab, label, section, sub, rows: rowsOf(list, tab), count: list.length })
    }
    const subs = [...new Set(blocks.map((b) => b.sub))]
    // tiers that run across subsections (NeverSink's uniques) are only right when shown together
    const where = new Map<string, Set<string | undefined>>()
    for (const b of blocks) {
      const k = setKey(b)
      if (k != null) where.set(k, (where.get(k) ?? new Set()).add(b.sub))
    }
    const name = shortName(section, tab)
    if (subs.length === 1 || [...where.values()].some((s) => s.size > 1)) add(name, blocks)
    else for (const sub of subs) add(sub ? sub.replace(/\.$/, '') : name, blocks.filter((b) => b.sub === sub), sub ?? '')
  }
  return parts
}

// ---------------------------------------------------------------- changes

const withBases = (b: FBlock, values: string[]): FBlock => {
  const line = makeLine('BaseType', '==', values)
  const conds = baseLine(b) ? b.conds.map((c) => (c.key === 'BaseType' ? line : c)) : [...b.conds, line]
  // an empty list isn't a valid condition: the tier is commented out until something is put in it
  return touch(b, { conds, disabled: values.length ? false : true })
}
const isSorted = (v: string[]): boolean => v.every((x, i) => !i || v[i - 1].localeCompare(x) <= 0)

/** Puts an item in one tier of a set and takes it out of the others. */
export function moveToTier(doc: FilterDoc, set: number[], base: string, to: number): FilterDoc {
  const at = set.indexOf(to)
  return {
    ...doc,
    blocks: doc.blocks.map((b) => {
      const i = set.indexOf(b.id)
      if (i < 0) return b
      const have = baseLine(b)?.values ?? []
      if (b.id === to) {
        if (lists(b, base)) return b
        const next = [...have, base]
        return withBases(b, isSorted(have) ? next.sort((x, y) => x.localeCompare(y)) : next)
      }
      // A hide rule further down never gets to see it; NeverSink lists every item there on purpose.
      if (!lists(b, base) || (i > at && b.vis === 'Hide')) return b
      return withBases(b, have.filter((v) => !same(v, base)))
    })
  }
}

/** True when a rule is about more than this one item, so changing it changes others too. */
export const isShared = (b: FBlock, base: string): boolean => !(lists(b, base) && baseLine(b)!.values.length === 1)

/** Gives one item a rule of its own, just above the one that styles it now and looking the same. */
export function splitOff(doc: FilterDoc, id: number, base: string): { doc: FilterDoc; id: number } {
  const i = doc.blocks.findIndex((b) => b.id === id)
  const b = doc.blocks[i]
  const tag = tagFor(base)
  const own: FBlock = {
    ...b,
    id: doc.nextId,
    comment: b.type ? `$type->${b.type} $tier->${tag}` : base,
    tier: b.type ? tag : undefined,
    conds: [...b.conds.filter((c) => c.key !== 'BaseType'), makeLine('BaseType', '==', [base])],
    other: [],
    dirty: true
  }
  const blocks = [...doc.blocks]
  // section titles sit in the lines above a rule: they stay on top
  blocks.splice(i, 1, own, { ...b, lead: [] })
  return { doc: { ...doc, blocks, nextId: doc.nextId + 1 }, id: own.id }
}

/** A new, empty tier like the others, before the set's hidden ones. */
export function addTier(doc: FilterDoc, set: number[]): { doc: FilterDoc; id: number } {
  const shown = doc.blocks.filter((b) => set.includes(b.id) && b.vis !== 'Hide')
  const like = shown[shown.length - 1] ?? doc.blocks.find((b) => b.id === set[set.length - 1])!
  const used = new Set(doc.blocks.filter((b) => b.type === like.type).map((b) => b.tier))
  let n = 1
  while (used.has(`new${n}`)) n++
  const nb = { ...withBases(like, []), id: doc.nextId, lead: [], other: [], comment: like.type ? `$type->${like.type} $tier->new${n}` : `New tier ${n}`, tier: like.type ? `new${n}` : undefined }
  const blocks = [...doc.blocks]
  blocks.splice(blocks.findIndex((b) => b.id === like.id) + 1, 0, nb)
  return { doc: { ...doc, blocks, nextId: doc.nextId + 1 }, id: nb.id }
}

// ---------------------------------------------------------------- plain words

const nice = (v: string): string => (/^\d+$/.test(v) ? Number(v).toLocaleString('en-US') : v)
const few = (v: string[], n = 3): string => (v.length > n ? `${v.slice(0, n).join(', ')} and ${v.length - n} more` : v.join(', '))
const NUM: Record<string, string> = {
  ItemLevel: 'item level', DropLevel: 'base level', Quality: 'quality', GemLevel: 'gem level', WaystoneTier: 'tier', UnidentifiedItemTier: 'unidentified tier',
  Width: 'width', Height: 'height', BaseArmour: 'armour', BaseEvasion: 'evasion', BaseEnergyShield: 'energy shield'
}
const FLAG: Record<string, [string, string]> = {
  Identified: ['identified', 'unidentified'], Corrupted: ['corrupted', 'not corrupted'], Mirrored: ['mirrored', 'not mirrored'], TwiceCorrupted: ['twice corrupted', 'not twice corrupted'],
  AnyEnchantment: ['enchanted', 'not enchanted'], IsVaalUnique: ['Vaal unique', 'not a Vaal unique'], HasVaalUniqueMod: ['with a Vaal unique modifier', 'without a Vaal unique modifier'],
  Fractured: ['fractured', 'not fractured'], Synthesised: ['synthesised', 'not synthesised'], Replica: ['replica', 'not a replica'], AlwaysShow: ['always shown by the game', 'not always shown by the game']
}

export function condWords(c: FLine): string {
  const v = c.values.map(nice)
  const not = c.op === '!' || c.op === '!='
  if (BOOL_CONDS.has(c.key)) return FLAG[c.key][(c.values[0]?.toLowerCase() === 'false') !== not ? 1 : 0]
  if (c.key === 'BaseType' || c.key === 'Class') {
    const list = few(c.values)
    return not ? `not ${list}` : c.op === '==' ? list : `named like “${list}”`
  }
  if (STRING_CONDS.has(c.key)) {
    const what = c.key === 'HasEnchantment' ? 'enchantment' : 'modifier'
    if (c.count != null) return `${c.op === '>=' ? c.count + ' or more' : c.op === '<=' ? c.count + ' or fewer' : c.op === '>' ? 'more than ' + c.count : c.op === '<' ? 'fewer than ' + c.count : c.count} of ${c.values.length} ${what}s`
    return `${not ? 'without' : 'with'} ${what} ${few(c.values, 2)}`
  }
  if (c.key === 'Rarity') {
    if (c.op === '<=') return `${v[0]} or lower rarity`
    if (c.op === '>=') return `${v[0]} or higher rarity`
    if (c.op === '<') return `below ${v[0]} rarity`
    if (c.op === '>') return `above ${v[0]} rarity`
    return (not ? 'not ' : '') + v.join(', ')
  }
  const range = c.op === '>=' ? `${v[0]} or more` : c.op === '<=' ? `${v[0]} or less` : c.op === '>' ? `more than ${v[0]}` : c.op === '<' ? `less than ${v[0]}` : not ? `not ${v.join(', ')}` : v.join(', ')
  if (c.key === 'StackSize') return range
  if (c.key === 'Sockets') return `${range} sockets`
  if (c.key === 'AreaLevel') {
    const n = Number(c.values[0])
    if (c.op === '<=' || c.op === '<') return `areas up to level ${c.op === '<' ? n - 1 : n}`
    if (c.op === '>=' || c.op === '>') return `areas from level ${c.op === '>' ? n + 1 : n}`
    return `areas of level ${range}`
  }
  return `${NUM[c.key] ?? c.key} ${range}`
}

/** What a rule catches, in a few words. The label beside it already names its first item. */
export function ruleWords(b: FBlock): { main: string; area: string } {
  const bases = b.conds.filter((c) => c.key === 'BaseType')
  const area = b.conds.filter((c) => c.key === 'AreaLevel').map(condWords).join(', ')
  const rest = b.conds.filter((c) => c.key !== 'AreaLevel' && c.key !== 'BaseType').map(condWords)
  for (const c of bases) if (c.op !== '==' || c.values.length > 1) rest.push(c.op === '==' ? `${c.values.length} items` : condWords(c))
  const main = rest.join(' · ') || (bases.length ? 'Any amount or kind' : 'Every item that reaches this rule')
  return { main: main.charAt(0).toUpperCase() + main.slice(1), area }
}
