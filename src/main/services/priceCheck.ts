// Price check: the item text the game copies on Ctrl+C, priced with poe.ninja, matched against
// the filter in use, with trade stats for "search similar" and warnings for waystone mods.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { shell } from 'electron'
import { getSettings } from '../settings'
import { activeLeague, priceIndex, type PriceIndex } from './ninja'
import { itemBases } from './itemBases'
import { activeFilterName, filtersDir, writeFilter } from './filters'
import { matchStat, ready as statsReady } from './tradeStats'
import { dangerMatches } from '../../shared/waystoneMods'
import { blockLabel, matchItem, parseFilter, parseItemText, type FBlock, type FilterDoc, type LootItem } from '../../shared/filterModel'
import { quickSearch } from './tradeQuick'
import type { FilterMatchInfo, FilterQuickAction, ItemPrice, PriceCheckItem, QuickResult } from '../../shared/types'
import { APP_NAME } from '../../shared/brand'

export const ITEM_TEXT = /^Item Class: .+\r?\nRarity: /m
const MARK = `${APP_NAME} quick rule`
/** Quick rules made before the app was renamed still count as ours. */
const OLD_MARKS = ['Companion quick rule']
const ours = (comment: string) => comment.includes(MARK) || OLD_MARKS.some((m) => comment.includes(m))

let current: { item: PriceCheckItem; loot: LootItem } | null = null
let areaLevel = 68
let basesCache: string[] | null = null
let prices: { at: number; index: PriceIndex } | null = null

export const getCurrent = () => current?.item ?? null
export const setAreaLevel = (n: number | undefined) => {
  if (n) areaLevel = n
}

async function knownBases(): Promise<string[]> {
  if (!basesCache) basesCache = (await itemBases().catch(() => [])).map((b) => b.name)
  return basesCache
}

async function index(league: string): Promise<PriceIndex> {
  if (!prices || Date.now() - prices.at > 10 * 60 * 1000 || prices.index.league !== league) prices = { at: Date.now(), index: await priceIndex(league) }
  return prices.index
}

/** Warm the caches so the first popup is quick. */
export async function warm(): Promise<void> {
  await Promise.allSettled([knownBases(), statsReady(), activeLeague(getSettings().league).then(index)])
}

// ---- the filter in use, parsed once per change ----
let docCache: { key: string; doc: FilterDoc } | null = null

function activeDoc(): { file: string; online: boolean; path: string; doc: FilterDoc } | null {
  const name = activeFilterName()
  if (!name) return null
  const local = join(filtersDir(), name.toLowerCase().endsWith('.filter') ? name : name + '.filter')
  const online = join(filtersDir(), 'OnlineFilters', name)
  const path = existsSync(local) ? local : existsSync(online) ? online : null
  if (!path) return null
  const key = `${path}:${statSync(path).mtimeMs}`
  if (docCache?.key !== key) docCache = { key, doc: parseFilter(readFileSync(path, 'utf8')) }
  return { file: path === local ? local.split(/[\\/]/).pop()! : name, online: path !== local, path, doc: docCache.doc }
}

/** Name a rule by its place in the filter ("Currency › Exceptional, tier s"), else by what it matches. */
function ruleName(b: FBlock): string {
  if (ours(b.comment)) return 'your quick rule'
  const where = [b.section, b.sub].filter(Boolean).join(' › ')
  const tier = b.tier ? `tier ${b.tier}` : ''
  return [where, tier].filter(Boolean).join(', ') || blockLabel(b)
}

function filterInfo(loot: LootItem): FilterMatchInfo | undefined {
  const f = activeDoc()
  if (!f) return undefined
  const r = matchItem(f.doc, loot, areaLevel)
  const last = r.blocks.length ? f.doc.blocks.find((b) => b.id === r.blocks[r.blocks.length - 1]) : undefined
  return {
    file: f.file.replace(/\.filter$/i, ''),
    online: f.online,
    vis: last ? r.style.vis : 'Default',
    rule: last ? ruleName(last) : undefined,
    ours: Boolean(last && ours(last.comment)),
    size: r.style.size
  }
}

export async function check(text: string): Promise<PriceCheckItem | null> {
  if (!ITEM_TEXT.test(text)) return null
  const loot = parseItemText(text, await knownBases())
  if (!loot) return null
  const clean = text.replace(/\r/g, '')
  const rarity = clean.match(/^Rarity: (.+)$/m)?.[1].trim() ?? 'Normal'
  await statsReady().catch(() => undefined)
  const s = getSettings()
  const danger = (loot.mods ?? []).filter((m) => s.dangerMods.some((d) => dangerMatches(m, d)))
  const props = clean
    .split(/\n-{4,}\n/)
    .find((p) => /^(Waystone Tier|Item Quantity|Item Rarity|Monster Pack Size):/m.test(p))
    ?.split('\n')
    .filter((l) => /:/.test(l) && !/^Waystone Tier/.test(l)) ?? []
  const stats = (loot.mods ?? []).flatMap((line) => {
    const m = matchStat(line)
    return m ? [{ ...m, text: line }] : []
  })
  const item: PriceCheckItem = {
    text: clean,
    name: loot.name,
    base: loot.base,
    cls: loot.cls,
    rarity,
    ilvl: loot.ilvl,
    stack: loot.stack,
    quality: loot.quality,
    gemLevel: loot.gemLevel,
    waystoneTier: loot.waystoneTier,
    corrupted: Boolean(loot.corrupted),
    // Usage help lines aren't mods.
    mods: (loot.mods ?? []).filter((m) => !/^(Can be used|Right click|Place into|Travel to|Shift click)/i.test(m)),
    props,
    stats,
    danger,
    isMap: /Waystone|Tablet/i.test(loot.cls),
    filter: filterInfo(loot),
    league: await activeLeague(s.league).catch(() => s.league || 'Standard')
  }
  current = { item, loot }
  return item
}

export async function lookup(): Promise<ItemPrice | null> {
  if (!current) return null
  const { item } = current
  const idx = await index(item.league)
  const keys = [item.name && `${item.name}|${item.base}`, item.name, item.base].filter(Boolean).map((k) => k!.toLowerCase())
  for (const k of keys) {
    const line = idx.byKey.get(k)
    if (!line) continue
    const qty = item.stack ?? 1
    return { each: line.exaltedValue, total: line.exaltedValue * qty, divineInExalted: idx.divineInExalted, change: line.change, volume: line.volume, matched: line.name, icon: line.icon }
  }
  return null
}

/** The trade search for this item's base (or unique name) and the chosen mods. */
function tradeQuery(statIds: string[], exactBase: boolean): { league: string; q: object } {
  if (!current) throw new Error('No item')
  const { item } = current
  const query: Record<string, unknown> = { status: { option: 'online' } }
  if (item.rarity === 'Unique' && item.name) {
    query.name = item.name
    query.type = item.base
  } else if (exactBase || !['Normal', 'Magic', 'Rare'].includes(item.rarity)) query.type = item.base
  const chosen = item.stats.filter((s) => statIds.includes(s.id))
  if (chosen.length)
    query.stats = [
      {
        type: 'and',
        filters: chosen.map((s) => ({ id: s.id, ...(s.value !== undefined ? { value: { min: s.value > 0 ? Math.floor(s.value * 0.9) : s.value } } : {}) }))
      }
    ]
  if (item.corrupted === false && ['Normal', 'Magic', 'Rare', 'Unique'].includes(item.rarity)) query.filters = { misc_filters: { filters: { corrupted: { option: 'false' } } } }
  return { league: item.league, q: { query, sort: { price: 'asc' } } }
}

/** Show the cheapest listings in the popup (see tradeQuick.ts). */
export async function quickTrade(statIds: string[], exactBase: boolean): Promise<QuickResult> {
  const { league, q } = tradeQuery(statIds, exactBase)
  return quickSearch(league, q)
}

/** Open the official trade site with the same search. */
export async function openTrade(statIds: string[], exactBase: boolean): Promise<void> {
  const { league, q } = tradeQuery(statIds, exactBase)
  const url = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(q))}`
  // Dev self-test: log the link instead of opening the browser.
  if (process.env['POE_COMPANION_NO_OPEN']) return void console.log('TRADE_URL ' + url)
  await shell.openExternal(url)
}

// ---- quick filter rules ----
function quickBlock(action: FilterQuickAction, loot: LootItem, rarity: string): string {
  const gear = ['Normal', 'Magic', 'Rare', 'Unique'].includes(rarity)
  const conds = [`\tBaseType == "${loot.base.replace(/"/g, '')}"`]
  if (gear && rarity !== 'Unique') conds.push('\tRarity <= Rare')
  if (rarity === 'Unique') conds.push('\tRarity Unique')
  if (action === 'hide') return [`Hide # ${MARK}: hide`, ...conds].join('\n')
  if (action === 'show') return [`Show # ${MARK}: show`, ...conds, '\tSetFontSize 36'].join('\n')
  return [
    `Show # ${MARK}: highlight`,
    ...conds,
    '\tSetFontSize 45',
    '\tSetTextColor 255 255 255 255',
    '\tSetBorderColor 255 255 255 255',
    '\tSetBackgroundColor 210 0 120 255',
    '\tPlayEffect Pink',
    '\tMinimapIcon 0 Pink Star',
    '\tPlayAlertSound 6 300'
  ].join('\n')
}

// Quick rules are added and removed as plain text, so taking one away restores the file exactly.
const RULE_START = /^\s*(Show|Hide|Minimal)\b/

function removeQuick(text: string, base: string): string {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!(RULE_START.test(lines[i]) && ours(lines[i]))) continue
    let j = i + 1
    while (j < lines.length && /^\s+\S/.test(lines[j])) j++
    if (!lines.slice(i, j).some((l) => l.includes(`BaseType == "${base}"`))) continue
    if (j < lines.length && lines[j].replace(/\r$/, '') === '') j++ // the blank line we added after it
    lines.splice(i, j - i)
    i--
  }
  return lines.join('\n')
}

function insertQuick(text: string, block: string): string {
  const cr = text.includes('\r\n') ? '\r' : ''
  const lines = text.split('\n')
  const at = lines.findIndex((l) => RULE_START.test(l))
  lines.splice(at < 0 ? lines.length : at, 0, ...block.split('\n').map((l) => l + cr), cr)
  return lines.join('\n')
}

/** Add (or take away) a companion rule for this base at the top of the filter in use. */
export async function filterAction(action: FilterQuickAction): Promise<FilterMatchInfo> {
  if (!current) throw new Error('No item')
  const f = activeDoc()
  if (!f) throw new Error('No filter is selected in the game')
  if (f.online) throw new Error('The filter in use is an online one. Save a copy of it in the Filters tab, select the copy in game, then try again.')
  const { loot, item } = current
  // Replace any earlier quick rule for this base, so rules don't pile up.
  let text = removeQuick(readFileSync(f.path, 'utf8'), loot.base.replace(/"/g, ''))
  if (action !== 'undo') text = insertQuick(text, quickBlock(action, loot, item.rarity))
  writeFilter(f.file, text)
  docCache = null
  const info = filterInfo(loot)!
  item.filter = info
  return info
}
