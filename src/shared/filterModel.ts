// Path of Exile 2 item filter language: parse a .filter into rule blocks, write it back, and work
// out how the game would show a given item (for the loot preview).
//
// Saving is conservative: a block nobody touched is written back exactly as it was read, so
// editing one rule in a 5,000-line filter (NeverSink's, say) changes only that rule's lines.

export type Visibility = 'Show' | 'Hide'
/** The Show / Small / Hide switch. Small is a Show rule with a small label: the game has no keyword for it. */
export type Look = Visibility | 'Small'

export interface FLine {
  key: string // condition or action keyword, e.g. "BaseType", "SetTextColor"; "" for comments/other
  op: string // "", "=", "==", "!=", "!", "<", "<=", ">", ">="
  count?: number // HasExplicitMod >=2 "a" "b": the 2
  values: string[] // unquoted
  raw: string // the line as written (re-made when edited)
}

export interface FBlock {
  id: number
  vis: Visibility
  comment: string // the "# ..." after Show/Hide
  lead: string[] // comment/blank lines above the block (section headers live here)
  conds: FLine[]
  actions: FLine[]
  other: FLine[] // comments or lines we don't know, kept as they were
  cont: boolean // Continue
  header: string // the Show/Hide line as written
  raw: string[] // original block lines (header + body) for a verbatim save
  dirty: boolean
  section: string
  sub?: string
  type?: string // NeverSink "$type->x"
  tier?: string // NeverSink "$tier->x"
  disabled?: boolean // the whole block is commented out (kept, not matched)
  wasSize?: string // the label size before Small ('' = none set), so Show can put it back
}

export interface FilterDoc {
  blocks: FBlock[]
  head: string[] // lines before the first block's lead
  tail: string[] // lines after the last block
  eol: string
  nextId: number
}

export const CONDITIONS = [
  'Class',
  'BaseType',
  'Rarity',
  'AreaLevel',
  'ItemLevel',
  'DropLevel',
  'Quality',
  'Sockets',
  'StackSize',
  'GemLevel',
  'WaystoneTier',
  'UnidentifiedItemTier',
  'Width',
  'Height',
  'BaseArmour',
  'BaseEvasion',
  'BaseEnergyShield',
  'HasExplicitMod',
  'HasEnchantment',
  'Identified',
  'Corrupted',
  'Mirrored',
  'TwiceCorrupted',
  'AnyEnchantment',
  'IsVaalUnique',
  'HasVaalUniqueMod',
  'Fractured',
  'Synthesised',
  'Replica',
  'AlwaysShow' // set by the game on some drops; filters test it like a flag
] as const

export const ACTIONS = [
  'SetTextColor',
  'SetBorderColor',
  'SetBackgroundColor',
  'SetFontSize',
  'MinimapIcon',
  'PlayEffect',
  'PlayAlertSound',
  'PlayAlertSoundPositional',
  'CustomAlertSound',
  'CustomAlertSoundOptional',
  'DisableDropSound',
  'EnableDropSound',
  'DisableDropSoundIfAlertSound',
  'EnableDropSoundIfAlertSound'
] as const

const COND_SET = new Set<string>(CONDITIONS)
const ACTION_SET = new Set<string>(ACTIONS)
/** Conditions whose values are names (quoted, matched by text). */
export const STRING_CONDS = new Set(['Class', 'BaseType', 'HasExplicitMod', 'HasEnchantment'])
export const BOOL_CONDS = new Set(['Identified', 'Corrupted', 'Mirrored', 'TwiceCorrupted', 'AnyEnchantment', 'IsVaalUnique', 'HasVaalUniqueMod', 'Fractured', 'Synthesised', 'Replica', 'AlwaysShow'])
export const RARITIES = ['Normal', 'Magic', 'Rare', 'Unique'] as const
export const MINIMAP_COLOURS = ['Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple'] as const
export const MINIMAP_SHAPES = ['Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite', 'Pentagon', 'UpsideDownHouse'] as const

const OP = /^(==|!=|!|<=|>=|<|>|=)(\d*)$/

function tokens(s: string): string[] {
  return s.match(/"[^"]*"|\S+/g) ?? []
}
const unq = (t: string) => (t.startsWith('"') && t.endsWith('"') && t.length >= 2 ? t.slice(1, -1) : t)

/** Split one body line into keyword / operator / values. */
export function parseLine(raw: string): FLine {
  const code = raw.replace(/^\s+/, '')
  // Strip a trailing comment that is outside quotes.
  let body = code
  let inQ = false
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '"') inQ = !inQ
    else if (code[i] === '#' && !inQ) {
      body = code.slice(0, i)
      break
    }
  }
  const t = tokens(body.trim())
  if (!t.length || !/^[A-Za-z]+$/.test(t[0])) return { key: '', op: '', values: [], raw }
  const key = t[0]
  let i = 1
  let op = ''
  let count: number | undefined
  const m = t[1]?.match(OP)
  if (m) {
    op = m[1]
    if (m[2]) count = Number(m[2])
    i = 2
  }
  return { key, op, count, values: t.slice(i).map(unq), raw }
}

const NEEDS_QUOTES = new Set([...STRING_CONDS, 'CustomAlertSound', 'CustomAlertSoundOptional'])

/** Write a condition/action back out as a line (tab-indented, like most filters). */
export function formatLine(l: Omit<FLine, 'raw'>): string {
  const vals = l.values.map((v, i) => (NEEDS_QUOTES.has(l.key) && (STRING_CONDS.has(l.key) || i === 0) ? `"${v}"` : v))
  const op = l.op ? l.op + (l.count != null ? String(l.count) : '') : ''
  return '\t' + [l.key, op, ...vals].filter((x) => x !== '').join(' ')
}

export function makeLine(key: string, op: string, values: string[], count?: number): FLine {
  const l = { key, op, values, count }
  return { ...l, raw: formatLine(l) }
}

// "Minimal" is only for Ruthless filters: the game refuses a normal filter that has it. Files with it are
// still read, and it is written back as a small Show rule.
const BLOCK = /^\s*(Show|Hide|Minimal)\b(.*)$/
const OFF_BLOCK = /^\s*#\s*(Show|Hide|Minimal)\s*(#.*)?$/
const MINIMAL = /^\s*#?\s*Minimal\b/
const SECTION = /^#\s*\[\[(\d+)\]\]\s*(.+?)\s*$/
const SUB = /^#\s*\[(\d+)\]\s*(.+?)\s*$/
const RULE_LINE = /^#\s*[=\-*~]{6,}\s*$/

export function parseFilter(text: string): FilterDoc {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split('\n') // each keeps its own '\r', if it had one
  const blocks: FBlock[] = []
  const head: string[] = []
  let pending: string[] = []
  let cur: FBlock | null = null
  let section = 'Rules'
  let sub: string | undefined
  let id = 0
  let seenSection = false

  // Section titles: NeverSink's "[[0100]] Gold" / "[0301] Crafting", else any comment line
  // framed by ===== or ----- rules (the usual hand-written filter style).
  function scanLead(lead: string[]) {
    lead.forEach((l, i) => {
      const s = l.match(SECTION)
      if (s) {
        section = s[2]
        sub = undefined
        seenSection = true
        return
      }
      const ss = l.match(SUB)
      if (ss && seenSection) {
        sub = ss[2]
        return
      }
      if (!seenSection && i > 0 && RULE_LINE.test(lead[i - 1]) && /^#\s*\S/.test(l) && !RULE_LINE.test(l)) {
        const title = l.replace(/^#\s*/, '').trim()
        if (title.length <= 60) {
          section = title
          sub = undefined
        }
      }
    })
  }

  function finish() {
    if (!cur) return
    // Trailing comments/blank lines belong to whatever follows.
    while (cur.raw.length > 1) {
      const last = cur.raw[cur.raw.length - 1]
      if (last.trim() === '' || (/^\S/.test(last) && last.startsWith('#'))) {
        pending.unshift(last)
        cur.raw.pop()
        const o = cur.other[cur.other.length - 1]
        if (o && o.raw === last) cur.other.pop()
      } else break
    }
    blocks.push(MINIMAL.test(cur.header) ? setLook(cur, 'Small') : cur)
    cur = null
  }

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    // "Show # comment", or a switched-off rule "#Show" (only the bare keyword, so prose such as
    // "# Show all currency" stays a comment).
    const on = line.match(BLOCK)
    const off = on ? null : line.match(OFF_BLOCK)
    const b = on ?? off
    if (b) {
      finish()
      if (!blocks.length) {
        scanLead(pending) // the first section's title can sit in the header part
        // Everything before the first block's own lead is the file header.
        const split = leadStart(pending)
        head.push(...pending.slice(0, split))
        pending = pending.slice(split)
      }
      scanLead(pending)
      const comment = (b[2] ?? '').replace(/^\s*#?\s*/, '').trim()
      cur = {
        id: id++,
        vis: b[1] === 'Hide' ? 'Hide' : 'Show',
        comment,
        lead: pending,
        conds: [],
        actions: [],
        other: [],
        cont: false,
        header: line,
        raw: [rawLine],
        dirty: false,
        section,
        sub,
        disabled: Boolean(off),
        ...tags(comment)
      }
      pending = []
      continue
    }
    if (!cur) {
      pending.push(rawLine)
      continue
    }
    if (cur.disabled) {
      // Body of a commented-out block: "#   BaseType ..." lines.
      const inner = line.replace(/^\s*#/, '')
      if (/^\s*#/.test(line) && /^\s+[A-Z]/.test(inner)) {
        cur.raw.push(rawLine)
        addBody(cur, parseLine(inner), rawLine)
        continue
      }
      finish()
      pending.push(rawLine)
      continue
    }
    cur.raw.push(rawLine)
    addBody(cur, parseLine(line), rawLine)
  }
  finish()
  return { blocks, head, tail: pending, eol, nextId: id }
}

function addBody(b: FBlock, l: FLine, line: string) {
  if (l.key === 'Continue') b.cont = true
  else if (COND_SET.has(l.key)) b.conds.push(l)
  else if (ACTION_SET.has(l.key) || /^(Set|Play|Custom|Enable|Disable|Minimap)/.test(l.key)) b.actions.push(l)
  else b.other.push({ ...l, raw: line })
}

/** Index in the comment run where the first block's own lead starts (its section header). */
function leadStart(p: string[]): number {
  for (let i = p.length - 1; i >= 0; i--) if (p[i].trim() === '') return i + 1
  return 0
}

function tags(comment: string): { type?: string; tier?: string } {
  return {
    type: comment.match(/\$type->(\S+)/)?.[1],
    tier: comment.match(/\$tier->(\S+)/)?.[1]
  }
}

/** The lines a block writes out: verbatim if untouched, otherwise rebuilt. */
export function blockLines(b: FBlock, eol = '\n'): string[] {
  if (!b.dirty) return b.raw
  const pre = b.disabled ? '#' : ''
  const out = [pre + b.vis + (b.comment ? ' # ' + b.comment : '')]
  for (const l of [...b.conds, ...b.actions]) out.push(pre + l.raw)
  if (b.cont) out.push(pre + '\tContinue')
  for (const l of b.other) out.push(l.raw)
  const cr = eol === '\r\n' ? '\r' : ''
  return out.map((l) => l.replace(/\r$/, '') + cr)
}

export function serializeFilter(doc: FilterDoc): string {
  const out: string[] = [...doc.head]
  for (const b of doc.blocks) out.push(...b.lead, ...blockLines(b, doc.eol))
  out.push(...doc.tail)
  return out.join('\n')
}

// ---------------------------------------------------------------- editing helpers

export function touch(b: FBlock, patch: Partial<FBlock>): FBlock {
  return { ...b, ...patch, dirty: true }
}

export function getAction(b: FBlock, key: string): FLine | undefined {
  return b.actions.find((a) => a.key === key)
}

export function setAction(b: FBlock, key: string, values: string[] | null): FBlock {
  const actions = b.actions.filter((a) => a.key !== key)
  if (values) {
    const at = b.actions.findIndex((a) => a.key === key)
    const line = makeLine(key, '', values)
    if (at >= 0) actions.splice(at, 0, line)
    else actions.push(line)
  }
  return touch(b, { actions })
}

const SMALL = 18
const sizeOf = (b: FBlock): string => getAction(b, 'SetFontSize')?.values[0] ?? ''
const smallSize = (b: FBlock): boolean => sizeOf(b) !== '' && Number(sizeOf(b)) <= SMALL

export const lookNow = (b: FBlock): Look => (b.vis === 'Show' && smallSize(b) ? 'Small' : b.vis)

export function setLook(b: FBlock, look: Look): FBlock {
  if (look === 'Hide') return touch(b, { vis: 'Hide' })
  const n = touch(b, { vis: 'Show' })
  if (look === 'Small') return smallSize(b) ? n : { ...setAction(n, 'SetFontSize', [String(SMALL)]), wasSize: sizeOf(b) }
  if (!smallSize(b)) return n
  // no size to go back to: leave it to the game (32)
  return { ...setAction(n, 'SetFontSize', b.wasSize ? [b.wasSize] : null), wasSize: undefined }
}

/** A filter's text without the keyword the game refuses. Any other text comes back untouched. */
export const withoutMinimal = (text: string): string => (/^\s*#?\s*Minimal\s*(#.*)?$/m.test(text) ? serializeFilter(parseFilter(text)) : text)

export function newBlock(doc: FilterDoc, section: string, sub?: string): FBlock {
  return {
    id: doc.nextId++,
    vis: 'Show',
    comment: 'Custom rule',
    lead: [''],
    conds: [makeLine('BaseType', '==', [])],
    actions: [makeLine('SetFontSize', '', ['40']), makeLine('SetTextColor', '', ['255', '255', '255', '255'])],
    other: [],
    cont: false,
    header: '',
    raw: [],
    dirty: true,
    section,
    sub
  }
}

/** Parse a block's raw text typed in the editor (the "edit as text" box). */
export function reparseBlock(b: FBlock, text: string): FBlock {
  const doc = parseFilter(text)
  const nb = doc.blocks[0]
  if (!nb) throw new Error('A rule must start with Show or Hide')
  if (doc.blocks.length > 1) throw new Error('That text has more than one rule in it')
  return { ...nb, id: b.id, lead: b.lead, section: b.section, sub: b.sub, dirty: true, raw: nb.raw }
}

// ---------------------------------------------------------------- matching (loot preview)

export interface LootItem {
  base: string
  cls: string // filter class name, e.g. "Body Armours"
  name?: string // rare/unique name shown on the label
  rarity: (typeof RARITIES)[number]
  ilvl: number
  dropLevel?: number
  quality?: number
  sockets?: number
  stack?: number
  w: number
  h: number
  gemLevel?: number
  waystoneTier?: number
  unidTier?: number
  identified?: boolean
  corrupted?: boolean
  mirrored?: boolean
  twiceCorrupted?: boolean
  anyEnchant?: boolean
  vaalUnique?: boolean
  fractured?: boolean
  synthesised?: boolean
  mods?: string[]
  enchants?: string[]
  armour?: number
  evasion?: number
  es?: number
}

export interface LabelStyle {
  text: number[]
  border?: number[]
  bg: number[]
  size: number
  icon?: { size: number; colour: string; shape: string }
  beam?: { colour: string; temp: boolean }
  sound?: string
  soundVol?: number
  vis: Visibility | 'Default'
}

export interface MatchResult {
  style: LabelStyle
  blocks: number[] // ids of every block applied, last one decides visibility
  unknown: string[] // condition keywords we can't evaluate (counted as not matching)
}

function num(item: LootItem, key: string, area: number): number | undefined {
  switch (key) {
    case 'AreaLevel': return area
    case 'ItemLevel': return item.ilvl
    case 'DropLevel': return item.dropLevel ?? 1
    case 'Quality': return item.quality ?? 0
    case 'Sockets': return item.sockets ?? 0
    case 'StackSize': return item.stack ?? 1
    case 'GemLevel': return item.gemLevel ?? 0
    case 'WaystoneTier': return item.waystoneTier ?? 0
    case 'UnidentifiedItemTier': return item.identified ? 0 : (item.unidTier ?? 0)
    case 'Width': return item.w
    case 'Height': return item.h
    case 'BaseArmour': return item.armour ?? 0
    case 'BaseEvasion': return item.evasion ?? 0
    case 'BaseEnergyShield': return item.es ?? 0
    case 'Rarity': return RARITIES.indexOf(item.rarity)
  }
  return undefined
}

function bool(item: LootItem, key: string): boolean | undefined {
  switch (key) {
    case 'Identified': return Boolean(item.identified)
    case 'Corrupted': return Boolean(item.corrupted)
    case 'Mirrored': return Boolean(item.mirrored)
    case 'TwiceCorrupted': return Boolean(item.twiceCorrupted)
    case 'AnyEnchantment': return Boolean(item.anyEnchant || item.enchants?.length)
    case 'IsVaalUnique':
    case 'HasVaalUniqueMod': return Boolean(item.vaalUnique)
    case 'Fractured': return Boolean(item.fractured)
    case 'Synthesised': return Boolean(item.synthesised)
    case 'Replica':
    case 'AlwaysShow': return false
  }
  return undefined
}

function cmp(a: number, op: string, b: number): boolean {
  switch (op) {
    case '<': return a < b
    case '<=': return a <= b
    case '>': return a > b
    case '>=': return a >= b
    case '!':
    case '!=': return a !== b
    default: return a === b
  }
}

/** Does one condition hold for the item? null = keyword we can't evaluate. */
export function condHolds(c: FLine, item: LootItem, area: number): boolean | null {
  if (STRING_CONDS.has(c.key)) {
    const exact = c.op === '=='
    const neg = c.op === '!' || c.op === '!='
    const hit = (have: string) => {
      const h = have.toLowerCase()
      return (v: string) => (exact ? h === v.toLowerCase() : h.includes(v.toLowerCase()))
    }
    if (c.key === 'Class' || c.key === 'BaseType') {
      const have = c.key === 'Class' ? item.cls : item.base
      const any = c.values.some(hit(have))
      return neg ? !any : any
    }
    const list = c.key === 'HasExplicitMod' ? (item.mods ?? []) : (item.enchants ?? [])
    const n = c.values.filter((v) => list.some((m) => hit(m)(v))).length
    if (c.count != null) return cmp(n, c.op, c.count)
    return neg ? n === 0 : n > 0
  }
  const b = bool(item, c.key)
  if (b !== undefined) return b === (c.values[0]?.toLowerCase() !== 'false')
  const have = num(item, c.key, area)
  if (have === undefined) return null
  const vals = c.values.map((v) => (c.key === 'Rarity' ? RARITIES.indexOf(v as (typeof RARITIES)[number]) : Number(v))).filter((v) => !Number.isNaN(v) && v >= 0)
  if (!vals.length) return false
  if (!c.op || c.op === '=' || c.op === '==') return vals.includes(have)
  if (c.op === '!' || c.op === '!=') return !vals.includes(have)
  return cmp(have, c.op, vals[0])
}

export function blockMatches(b: FBlock, item: LootItem, area: number, unknown?: Set<string>): boolean {
  if (b.disabled) return false
  for (const c of b.conds) {
    const r = condHolds(c, item, area)
    if (r === null) unknown?.add(c.key)
    if (!r) return false
  }
  return true
}

const rgba = (v: string[]) => v.slice(0, 4).map(Number).concat(v.length < 4 ? [255] : [])

/** The game's own label colours when no rule says otherwise. */
export function defaultStyle(item: LootItem): LabelStyle {
  const c = item.cls
  let text = [200, 200, 200, 255]
  if (item.rarity === 'Magic') text = [136, 136, 255, 255]
  else if (item.rarity === 'Rare') text = [255, 255, 119, 255]
  else if (item.rarity === 'Unique') text = [175, 96, 37, 255]
  if (/Currency|Omen|Augment|Socketable/.test(c)) text = [170, 158, 130, 255]
  if (/Gem/.test(c)) text = [27, 162, 155, 255]
  if (/Quest/.test(c)) text = [74, 230, 58, 255]
  return { text, bg: [0, 0, 0, 200], size: 32, vis: 'Default' }
}

export function applyActions(s: LabelStyle, b: FBlock): LabelStyle {
  const n = { ...s, vis: b.vis }
  for (const a of b.actions) {
    const v = a.values
    switch (a.key) {
      case 'SetTextColor': n.text = rgba(v); break
      case 'SetBorderColor': n.border = rgba(v); break
      case 'SetBackgroundColor': n.bg = rgba(v); break
      case 'SetFontSize': n.size = Number(v[0]) || n.size; break
      case 'MinimapIcon':
        n.icon = Number(v[0]) === -1 ? undefined : { size: Number(v[0]) || 0, colour: v[1] ?? 'White', shape: v[2] ?? 'Circle' }
        break
      case 'PlayEffect':
        n.beam = v[0] === 'None' ? undefined : { colour: v[0] ?? 'White', temp: v[1] === 'Temp' }
        break
      case 'PlayAlertSound':
      case 'PlayAlertSoundPositional':
        n.sound = v[0] === 'None' ? undefined : `Sound ${v[0]}`
        n.soundVol = Number(v[1] ?? 100)
        break
      case 'CustomAlertSound':
      case 'CustomAlertSoundOptional':
        n.sound = v[0] && v[0] !== 'None' ? v[0] : undefined
        n.soundVol = Number(v[1] ?? 100)
        break
    }
  }
  return n
}

export function matchItem(doc: FilterDoc, item: LootItem, area: number): MatchResult {
  let style = defaultStyle(item)
  const ids: number[] = []
  const unknown = new Set<string>()
  for (const b of doc.blocks) {
    if (!blockMatches(b, item, area, unknown)) continue
    style = applyActions(style, b)
    ids.push(b.id)
    if (!b.cont) break
  }
  return { style, blocks: ids, unknown: [...unknown] }
}

export function blockStyle(b: FBlock): LabelStyle {
  return applyActions({ text: [200, 200, 200, 255], bg: [0, 0, 0, 200], size: 32, vis: b.vis }, b)
}

/** A short name for a block: its first base type, else its class, else its comment. */
export function blockLabel(b: FBlock): string {
  const bt = b.conds.find((c) => c.key === 'BaseType')
  if (bt?.values.length) return bt.values[0] + (bt.values.length > 1 ? ` +${bt.values.length - 1}` : '')
  const cl = b.conds.find((c) => c.key === 'Class')
  if (cl?.values.length) return cl.values[0] + (cl.values.length > 1 ? ` +${cl.values.length - 1}` : '')
  return b.comment.replace(/[$%!]\S+/g, '').trim() || 'Any item'
}

// ---------------------------------------------------------------- pasted items (Ctrl+C in game)

const ITEM_STATE = /^(Corrupted|Unidentified|Mirrored|Fractured Item|Synthesised Item|Split|Unmodifiable|Sanctified)$/
/** The game's own notes on how to use an item. */
export const USAGE_NOTE = /^(Can be used|Used automatically|Right[ -]click|Place into|Travel to|Shift[ -]click)/i

/**
 * A unique's flavour text is the last block of the copied text, before "Corrupted" and usage notes. It's
 * left out, unless it looks like mods: numbers in it, and not a quote ("Prototype #8 makes it ...").
 */
function withoutFlavour(blocks: string[][]): string[][] {
  let i = blocks.length - 1
  while (i > 0 && (blocks[i].every((l) => ITEM_STATE.test(l) || /^Note:/.test(l)) || USAGE_NOTE.test(blocks[i][0]))) i--
  const last = blocks[i]
  if (i < 1 || last.some((l) => /^\{.*\}$|\(\w+\)$/.test(l))) return blocks
  if (!modLines(blocks.slice(0, i).flat()).length) return blocks // the only text there is: its mods
  return /^["\u201c]/.test(last[0]) || !last.some((l) => /\d/.test(l)) ? blocks.filter((_, n) => n !== i) : blocks
}

/** Read the text the game copies when you hover an item and press Ctrl+C. */
/**
 * Mod lines from a copied item. Ctrl+Alt+C (the game's advanced copy) adds a "{ Prefix Modifier … }"
 * header before each mod and roll ranges after its numbers ("108(85-109)%"): the ranges are dropped,
 * and lines under an implicit header get "(implicit)", as the plain copy writes them.
 */
function modLines(lines: string[]): string[] {
  const out: string[] = []
  let implicit = false
  for (const raw of lines) {
    const l = raw.trim()
    if (!l) continue
    if (/^\{.*\}$/.test(l)) {
      implicit = /implicit/i.test(l)
      continue
    }
    if (/:/.test(l) || ITEM_STATE.test(l)) continue
    let m = l.replace(/(\d)\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, '$1')
    if (implicit && !/\((\w+)\)$/.test(m)) m += ' (implicit)'
    out.push(m)
  }
  return out
}

export function parseItemText(text: string, knownBases: string[]): LootItem | null {
  const parts = text.replace(/\r/g, '').split(/\n-{4,}\n/)
  const top = parts[0]?.split('\n').map((l) => l.trim()).filter(Boolean) ?? []
  const cls = top.find((l) => l.startsWith('Item Class:'))?.slice(11).trim()
  const rarityRaw = top.find((l) => l.startsWith('Rarity:'))?.slice(7).trim()
  if (!cls || !rarityRaw) return null
  const names = top.filter((l) => !/^(Item Class|Rarity):/.test(l))
  const rarity = (['Normal', 'Magic', 'Rare', 'Unique'].includes(rarityRaw) ? rarityRaw : 'Normal') as LootItem['rarity']
  const all = text.replace(/\r/g, '')
  const grab = (re: RegExp) => {
    const m = all.match(re)
    return m ? Number(m[1]) : undefined
  }
  let base = names[names.length - 1] ?? ''
  let name: string | undefined
  if ((rarity === 'Rare' || rarity === 'Unique') && names.length >= 2) name = names[0]
  else {
    // Magic/normal names carry affixes ("Superior", "of the Bear"): find the base inside.
    const hit = knownBases.filter((b) => base.includes(b)).sort((a, b) => b.length - a.length)[0]
    if (hit) base = hit
  }
  const socketLine = all.match(/^Sockets:\s*(.+)$/m)?.[1] ?? ''
  const stack = all.match(/^Stack Size:\s*([\d,.]+)/m)?.[1]
  const blocks = parts.slice(1).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length)
  const mods = modLines((rarity === 'Unique' ? withoutFlavour(blocks) : blocks).flat())
  return {
    base,
    cls,
    name,
    rarity,
    ilvl: grab(/^Item Level:\s*(\d+)/m) ?? 1,
    quality: grab(/^Quality:\s*\+?(\d+)/m),
    sockets: socketLine ? socketLine.split(/\s+/).filter(Boolean).length : undefined,
    stack: stack ? Number(stack.replace(/[,.]/g, '')) : undefined,
    gemLevel: /Gem/.test(cls) ? grab(/^Level:\s*(\d+)/m) : undefined,
    waystoneTier: grab(/^Waystone Tier:\s*(\d+)/m),
    identified: !/^Unidentified$/m.test(all),
    corrupted: /^Corrupted$/m.test(all),
    mirrored: /^Mirrored$/m.test(all),
    w: 1,
    h: 1,
    mods
  }
}
