// Search Builder (Play tab): turns picked mods into a short text for the game's own search box.
// The game's search is case-insensitive. Quotes hold one part together, | means "or", a space
// between parts means "and", and ! at the start of a part means "not".
// Everything here is plain code (no Electron), so both systems and the tests share it.

export type SearchKind = 'way' | 'tab' | 'gear' | 'relic'

export interface SearchMod {
  t: string // the line, with # for each number
  in?: string[] // tablets, gear types or relic sizes that can have it; empty = all of the kind
  max?: number // its highest roll, when it has one whole number a "at least" can be asked of
}
/** Per kind: the mods, and other words its items carry (affix names), which a search must not hit. */
export type SearchData = Record<SearchKind, { mods: SearchMod[]; words: string }>

export interface Search {
  kind: SearchKind
  sub: string // waystone tier, tablet, gear type or relic size; '' = any
  rarity?: string // gear only
  pick: Record<string, 'want' | 'avoid'> // by line
  min: Record<string, number> // "at least", by line
  all: boolean // every wanted mod, not just one of them
}
export interface SavedSearch extends Search {
  id: string
  name: string
}

// ---------- what each kind can be narrowed to: [id, label, search text] ----------

type Sub = readonly [id: string, label: string, text: string]

const TIERS: Sub[] = [
  ['11', 'Tier 11 and up', 'tier 1[1-6]'],
  ['14', 'Tier 14 and up', 'tier 1[4-6]'],
  ['15', 'Tier 15 and up', 'tier 1[56]'],
  ['16', 'Tier 16 only', 'tier 16']
]
const TABLETS: Sub[] = (
  [
    ['breach', 'Breach'],
    ['abyss', 'Abyss'],
    ['ritual', 'Ritual'],
    ['delirium', 'Delirium'],
    ['expedition', 'Expedition'],
    ['incursion', 'Temple'],
    ['map_boss', 'Overseer'],
    ['generic', 'Irradiated']
  ] as const
).map(([id, name]) => [id, `${name} Tablet`, `${name.toLowerCase()} tablet`])
const RELICS: Sub[] = [
  ['small', 'Small (Urn, Seal)', 'urn relic|seal relic'],
  ['medium', 'Medium (Amphora, Tapestry)', 'amphora|tapestry'],
  ['large', 'Large (Vase, Coffer, Incense)', 'vase r|coffer|incense']
]

// Gear types: the name the game writes after "Item Class:", and the tags its bases have.
const DEFENCES = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int']
const worn = (slot: string) => DEFENCES.map((d) => [slot, 'armour', `${d}_armour`])
const held = (type: string, hands: 'one' | 'two', ...more: string[]) => [[type, `${hands}_hand_weapon`, 'weapon', ...more]]
const GEAR: [id: string, label: string, tags: string[][]][] = [
  ['rings', 'Rings', [['ring']]],
  ['amulets', 'Amulets', [['amulet']]],
  ['belts', 'Belts', [['belt']]],
  ['helmets', 'Helmets', worn('helmet')],
  ['body armours', 'Body Armours', worn('body_armour')],
  ['gloves', 'Gloves', worn('gloves')],
  ['boots', 'Boots', worn('boots')],
  ['tower shields', 'Tower Shields', [['shield', 'armour', 'str_armour', 'str_shield']]],
  ['bucklers', 'Bucklers', [['shield', 'armour', 'dex_armour', 'dex_shield', 'buckler']]],
  ['targes', 'Targes', [['shield', 'armour', 'str_dex_armour', 'str_dex_shield', 'targe']]],
  ['crest shields', 'Crest Shields', [['shield', 'armour', 'str_int_armour', 'str_int_shield', 'crest']]],
  ['foci', 'Foci', [['focus', 'armour', 'int_armour']]],
  ['quivers', 'Quivers', [['quiver']]],
  ['wands', 'Wands', [['wand', 'onehand']]],
  ['sceptres', 'Sceptres', [['sceptre', 'onehand']]],
  ['staves', 'Staves', [['staff', 'twohand']]],
  ['quarterstaves', 'Quarterstaves', held('warstaff', 'two')],
  ['bows', 'Bows', held('bow', 'two', 'ranged')],
  ['crossbows', 'Crossbows', held('crossbow', 'two', 'ranged')],
  ['spears', 'Spears', held('spear', 'one')],
  ['daggers', 'Daggers', held('dagger', 'one')],
  ['claws', 'Claws', held('claw', 'one')],
  ['flails', 'Flails', held('flail', 'one')],
  ['one hand maces', 'One Hand Maces', held('mace', 'one')],
  ['two hand maces', 'Two Hand Maces', held('mace', 'two')],
  ['one hand swords', 'One Hand Swords', held('sword', 'one')],
  ['two hand swords', 'Two Hand Swords', held('sword', 'two')],
  ['one hand axes', 'One Hand Axes', held('axe', 'one')],
  ['two hand axes', 'Two Hand Axes', held('axe', 'two')],
  ['talismans', 'Talismans', held('talisman', 'two')],
  ['traps', 'Traps', held('trap', 'two', 'ranged')]
]

export const SUBS: Record<SearchKind, Sub[]> = {
  way: TIERS,
  tab: TABLETS,
  gear: GEAR.map(([id, label]) => [id, label, `class: ${id}`]),
  relic: RELICS
}
export const RARITIES: Sub[] = [
  ['normal', 'Normal', 'rarity: normal'],
  ['magic', 'Magic', 'rarity: magic'],
  ['rare', 'Rare', 'rarity: rare']
]

// A waystone's rewards aren't written with its mods: the game adds them up at the top ("Pack Size: +21%").
const REWARD_LINE = /more (Waystones found|Rarity of Items|Pack size|Magic and Rare Monsters|Effectiveness)/
const TOTALS: SearchMod[] = ['Item Rarity', 'Pack Size', 'Monster Rarity', 'Monster Effectiveness', 'Waystone Drop Chance'].map((n) => ({ t: `${n}: #%`, max: 300 }))
export const isTotal = (line: string) => TOTALS.some((m) => m.t === line)

// ---------- the mod lists, from RePoE's mods.min.json ----------

export interface RawMod {
  domain?: string
  generation_type?: string
  name?: string
  text?: string
  spawn_weights?: { tag: string; weight: number }[]
}

const plain = (l: string) => l.replace(/\[[^\]|]*\|([^\]]*)\]/g, '$1').replace(/\[([^\]]*)\]/g, '$1')
/** "[Rarity|Rare] Monsters have (5-9)% ..." -> "Rare Monsters have #% ..." */
export const pattern = (l: string) =>
  plain(l)
    .replace(/\(-?[\d.]+--?[\d.]+\)/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[+-]#/g, '#')
    .trim()

/** The highest number in a line with a single, whole, positive one. */
function topRoll(l: string): number | undefined {
  const t = plain(l)
  if (pattern(l).split('#').length !== 2 || /\d\.\d|-\d+%|\(-/.test(t.replace(/\((\d+)-(\d+)\)/g, '$1 $2'))) return undefined
  return Math.max(...(t.match(/\d+/g) ?? []).map(Number))
}

/** Like the game: the first tag in the list that the item has decides. */
const canHave = (m: RawMod, tags: string[]) => (m.spawn_weights?.find((w) => w.tag === 'default' || tags.includes(w.tag))?.weight ?? 0) > 0

const MAPS = ['low', 'medium', 'high', 'highest'].map((t) => [`map_key_${t}`])

export function searchData(all: Record<string, RawMod>): SearchData {
  const lists = { way: new Map(), tab: new Map(), gear: new Map(), relic: new Map() } as Record<SearchKind, Map<string, { in: Set<string>; max?: number; decimals?: boolean }>>
  const words = { way: new Set(), tab: new Set(), gear: new Set(), relic: new Set() } as Record<SearchKind, Set<string>>

  const add = (kind: SearchKind, m: RawMod, subs: string[]) => {
    if (m.name) words[kind].add(m.name.toLowerCase())
    for (const l of (m.text ?? '').split('\n')) {
      const t = pattern(l)
      if (!t || (kind === 'way' && REWARD_LINE.test(t))) continue
      const e = lists[kind].get(t) ?? { in: new Set<string>() }
      for (const s of subs) e.in.add(s)
      const top = topRoll(l)
      if (top === undefined) e.decimals = true
      else e.max = Math.max(e.max ?? 0, top)
      lists[kind].set(t, e)
    }
  }

  for (const m of Object.values(all)) {
    if (!['prefix', 'suffix'].includes(m.generation_type ?? '')) continue
    if (m.domain === 'area' && MAPS.some((t) => canHave(m, t))) add('way', m, [])
    else if (m.domain === 'desecrated' && canHave(m, ['map'])) {
      // only from an Abyss, so not in the list, but a search must still not hit them
      for (const l of (m.text ?? '').split('\n')) words.way.add(pattern(l).toLowerCase())
    } else if (m.domain === 'tablet') {
      const on = TABLETS.map((s) => s[0]).filter((id) => canHave(m, [`tower_augment_${id}`]))
      if (on.length) add('tab', m, on)
    } else if (m.domain === 'sanctum_relic') {
      const on = RELICS.map((s) => s[0]).filter((id) => canHave(m, [`${id}_sanctum_relic`]))
      if (on.length) add('relic', m, on)
    } else if (m.domain === 'item') {
      const on = GEAR.filter(([, , bases]) => bases.some((t) => canHave(m, t))).map((g) => g[0])
      if (on.length) add('gear', m, on)
    }
  }

  const out = {} as SearchData
  for (const kind of Object.keys(lists) as SearchKind[]) {
    const every = SUBS[kind].length
    for (const t of lists[kind].keys()) words[kind].delete(t.toLowerCase())
    out[kind] = {
      mods: [...lists[kind]].map(([t, e]) => ({
        t,
        ...(e.in.size && e.in.size < every ? { in: [...e.in] } : {}),
        ...(e.max && !e.decimals ? { max: e.max } : {})
      })),
      words: [...words[kind]].join('\n')
    }
  }
  out.way.mods.push(...TOTALS)
  return out
}

// ---------- how the list is grouped on screen ----------

const GROUPS: Record<SearchKind, [string, RegExp][]> = {
  way: [
    ['Hurts you', /^Players|Player Resistances/],
    ['Ground effects', /^Area/],
    ['Rewards', /: #%$/],
    ['Tougher monsters', /^(?!.*Penetrates).*(Armoured|Evasive|Energy Shield|Life|Resistances|Threshold|Curses|reduced Extra Damage)/],
    ['Monster damage', /./]
  ],
  tab: [['Mods', /./]],
  relic: [
    ['Honour', /Honour/],
    ['Rewards and rooms', /Keys?\b|Relics|Merchant|Sacred Water|Rooms?\b/],
    ['Bosses, monsters and traps', /Monsters|Bosses|Traps/],
    ['Your character', /./]
  ],
  gear: [
    ['Minions and allies', /Minion|Allies|Presence|Offering|Command Skill|Puppet/],
    ['Resistances', /Resistance/],
    ['Skill levels', /to Level of all/],
    ['Attributes', /to (Strength|Dexterity|Intelligence|all Attributes)|Attribute Requirements/],
    ['Flasks and charms', /Flask|Charm/],
    ['Spells', /Spell|Cast Speed|Curse|as Extra|Infusion|Exposure|Withered|Flammability|Freeze Buildup|chance to Shock/],
    ['Attacks and crits', /Attack|Critical Hit Chance|Critical Damage|^Adds|Physical Damage$|Accuracy|Projectile|Pierce|Stun Buildup|Bow|bolt|Grenade|Fissure|Aftershock|Break|Rage|Leech|(Fire|Cold|Lightning|Chaos) Damage$/],
    ['Life, mana and spirit', /Life|Mana|Spirit/],
    ['Defence', /Armour|Evasion|Energy Shield|Deflection|Stun Threshold|Block|Damage Reduction|reduced .*(Duration|duration)|reduced Critical|Thorns/],
    ['Other', /./]
  ]
}
/** Groups in the order they are shown. */
export const GROUP_ORDER: Record<SearchKind, string[]> = {
  way: ['Hurts you', 'Monster damage', 'Tougher monsters', 'Ground effects', 'Rewards'],
  tab: ['On this tablet', 'On any tablet', 'Mods'],
  relic: ['Honour', 'Rewards and rooms', 'Bosses, monsters and traps', 'Your character'],
  gear: ['Life, mana and spirit', 'Resistances', 'Attributes', 'Defence', 'Skill levels', 'Spells', 'Attacks and crits', 'Minions and allies', 'Flasks and charms', 'Other']
}
export function groupOf(kind: SearchKind, m: SearchMod, sub: string): string {
  if (kind === 'tab' && sub) return m.in ? 'On this tablet' : 'On any tablet'
  if (kind === 'gear' && /increased Movement Speed/.test(m.t)) return 'Life, mana and spirit'
  return GROUPS[kind].find(([, re]) => re.test(m.t))![0]
}
export const modsFor = (d: SearchData, kind: SearchKind, sub: string): SearchMod[] =>
  kind === 'way' || !sub ? d[kind].mods : d[kind].mods.filter((m) => !m.in || m.in.includes(sub))

// ---------- the text ----------

// What every item of a kind says besides its mods. A search piece must not be in here either.
const OWN_TEXT: Record<SearchKind, string> = {
  way: 'item class: waystones\nrarity: normal magic rare unique\nwaystone (tier 15)\nwaystone tier: 15\nwaystone drop chance: item rarity: monster pack size: magic monsters: rare monsters: monster rarity: monster effectiveness: revives available:\nitem level: 80\nunidentified corrupted mirrored\ncan be used in a map device, allowing you to enter a map. waystones can only be used once.',
  tab: `item class: tablet\nrarity: normal magic rare unique\n${TABLETS.map((t) => t[2]).join('\n')}\nprecursor uses remaining item level: 80\nunidentified corrupted mirrored\ncan be used in a personal map device to add modifiers to a map.`,
  relic: 'item class: relics\nrarity: normal magic rare unique\nurn relic\nseal relic\namphora relic\ntapestry relic\nvase relic\ncoffer relic\nincense relic\nitem level: 80\nunidentified corrupted mirrored\nplace this item on the relic altar at the start of the trial of the sekhemas',
  gear: `${GEAR.map((g) => `item class: ${g[0]}`).join('\n')}\nrarity: normal magic rare unique\nquality: sockets: requires: level str dex int strength dexterity intelligence\narmour: evasion rating: energy shield: block chance: spirit: physical damage: fire damage: cold damage: lightning damage: chaos damage: elemental damage: critical hit chance: attacks per second: weapon range: reload time: bolts per shot:\nitem level: 80\nunidentified corrupted mirrored\ngrants skill: level\ncan only be equipped if you are wielding a bow.`
}

const digits = (n: number) => '[0-9]'.repeat(n)
const from = (d: number) => (d === 9 ? '9' : `[${d}-9]`)

/** A pattern for whole numbers of at least n, for a mod that rolls up to max. */
export function atLeast(n: number, max: number): string {
  const s = String(Math.max(1, Math.floor(n)))
  const len = s.length
  const alts: string[] = []
  for (let i = len - 1; i >= 0; i--) {
    // 30 needs no "3[0-9]" beside "[4-9][0-9]": [3-9][0-9] is both
    const zeros = /^0*$/.test(s.slice(i + 1))
    if (zeros && i < len - 1) alts.length = 0
    const d = Number(s[i]) + (zeros ? 0 : 1)
    if (d <= 9) alts.push(s.slice(0, i) + from(d) + digits(len - 1 - i))
  }
  // Two mods can add up on one item, so leave room above the highest single roll.
  for (let l = len + 1; l <= String(Math.ceil(Math.max(max, n) * 1.5)).length; l++) alts.push('[1-9]' + digits(l - 1))
  return alts.length > 1 ? `(${alts.reverse().join('|')})` : alts[0]
}

const low = (t: string) => t.toLowerCase()
/** "Azmeri Spirit" and "Azmeri Spirits" are one mod in two spellings. */
const twin = (a: string, b: string) => a === b || a === b + 's' || b === a + 's'

export interface Piece {
  text: string
  also: string[] // mods of the same items this can't be told apart from
}

/** The shortest text that finds this line and no other mod of its items. */
export function pieceFor(line: string, kind: SearchKind, data: SearchData, min?: number): Piece {
  const p = low(line)
  // "pack size: .": the dot stands for the plus sign
  if (isTotal(line)) return { text: `${p.split('#')[0]}.${min ? atLeast(min, 300) : '[1-9]'}`, also: [] }
  const { mods, words } = data[kind]
  const own = `${OWN_TEXT[kind]}\n${words}`
  const others = mods.map((m) => m.t).filter((t) => !twin(low(t), p))
  const longer = others.filter((t) => low(t).includes(p)) // "… Critical Hit Chance for Spells" holds "… Critical Hit Chance"
  const max = mods.find((m) => m.t === line)?.max
  const make = (rivals: string[]) => (min && max ? withNumber(p, min, max, rivals) : null) ?? words1(p, own, rivals) ?? words2(p, own, rivals)
  const strict = make(others.map(low))
  if (strict) return { text: strict, also: [] }
  const loose = make(others.filter((t) => !longer.includes(t)).map(low))
  return { text: loose ?? safe(p), also: longer }
}

/** A run of letters found nowhere else; one that starts a word reads better, so those go first. */
function words1(p: string, own: string, rivals: string[]): string | null {
  const segs = p.split(/[^a-z ]+/)
  for (const wordStart of [true, false])
    for (let n = 4; n <= 44; n++)
      for (const s of segs)
        for (let i = 0; i + n <= s.length; i++) {
          const f = s.slice(i, i + n)
          if (f[0] === ' ' || f[n - 1] === ' ' || (wordStart && i > 0 && s[i - 1] !== ' ')) continue
          if (!own.includes(f) && !rivals.some((r) => r.includes(f))) return f
        }
  return null
}

/** Two words of the line, in order. */
function words2(p: string, own: string, rivals: string[]): string | null {
  const ws = p.split(/[^a-z]+/).filter((w) => w.length > 3)
  let best: string | null = null
  for (let i = 0; i < ws.length; i++)
    for (let j = i + 1; j < ws.length; j++)
      for (const a of new Set([ws[i].slice(0, 4), ws[i]]))
        for (const b of new Set([ws[j].slice(0, 4), ws[j]])) {
          const f = `${a}.*${b}`
          if (best && f.length >= best.length) continue
          const re = new RegExp(f)
          if (!re.test(own) && !rivals.some((r) => re.test(r))) best = f
        }
  return best
}

/** The number and the words that touch it: "[3-9][0-9]% increased m". */
function withNumber(p: string, min: number, max: number, rivals: string[]): string | null {
  const [head, tail] = p.split('#')
  const num = atLeast(min, max)
  const filled = rivals.map((r) => r.replace(/#/g, '50'))
  const free = (f: string) => !filled.some((r) => new RegExp(f).test(r))
  for (let n = 4; n <= tail.length; n++) if (tail[n - 1] !== ' ' && free('[0-9]' + safe(tail.slice(0, n)))) return num + safe(tail.slice(0, n))
  for (let n = 4; n <= head.length; n++) if (free(safe(head.slice(-n)) + '[0-9]')) return safe(head.slice(-n)) + num
  // Only both sides together say which mod it is.
  return free(safe(head) + '[0-9]+' + safe(tail)) ? safe(head) + num + safe(tail) : null
}

/** Signs that mean something to the search stand for "any sign" instead. */
const safe = (t: string) => t.replace(/#/g, '.*').replace(/[^a-z0-9 %,'.*]/g, '.')

export function searchText(s: Search, data: SearchData): string {
  const want: string[] = []
  const avoid: string[] = []
  for (const [line, how] of Object.entries(s.pick)) {
    const t = pieceFor(line, s.kind, data, how === 'want' ? s.min[line] : undefined).text
    const list = how === 'want' ? want : avoid
    if (t && !list.includes(t)) list.push(t)
  }
  const parts = [SUBS[s.kind].find((x) => x[0] === s.sub)?.[2], s.kind === 'gear' ? RARITIES.find((x) => x[0] === s.rarity)?.[2] : undefined]
  // Nobody can see an unidentified waystone's mods, so it doesn't count as free of them.
  if (s.kind === 'way' && avoid.length) avoid.unshift('unid')
  if (want.length) parts.push(...(s.all ? want : [want.join('|')]))
  if (avoid.length) parts.push('!' + avoid.join('|'))
  return parts.filter(Boolean).map((x) => `"${x}"`).join(' ')
}

/** What the game's search box holds (50 before patch 0.5). */
export const SEARCH_LIMIT = 250
