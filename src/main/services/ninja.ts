// poe.ninja (PoE2) prices. Endpoints confirmed from poe.ninja's own requests on 2026-12-19:
//   /poe2/api/data/index-state                                  -> leagues
//   /poe2/api/economy/exchange/current/overview?league&type     -> Currency Exchange items
//   /poe2/api/economy/stash/current/item/overview?league&type   -> uniques / tablets (stash listings)
// Every line has primaryValue in core.primary (divine); core.rates gives exalted/chaos per primary.
import type { EconomyCategory, NinjaLeague, PriceLine, PriceTable } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const BASE = 'https://poe.ninja/poe2/api'
const UA = USER_AGENT
const TTL = 15 * 60 * 1000

export const CATEGORIES: EconomyCategory[] = [
  { type: 'Currency', label: 'Currency', source: 'exchange' },
  { type: 'Fragments', label: 'Fragments', source: 'exchange' },
  { type: 'Abyss', label: 'Abyssal Bones', source: 'exchange' },
  { type: 'UncutGems', label: 'Uncut Gems', source: 'exchange' },
  { type: 'LineageSupportGems', label: 'Lineage Gems', source: 'exchange' },
  { type: 'Essences', label: 'Essences', source: 'exchange' },
  { type: 'SoulCores', label: 'Soul Cores', source: 'exchange' },
  { type: 'Idols', label: 'Idols', source: 'exchange' },
  { type: 'Runes', label: 'Runes', source: 'exchange' },
  { type: 'Ritual', label: 'Omens', source: 'exchange' },
  { type: 'Expedition', label: 'Expedition', source: 'exchange' },
  { type: 'Delirium', label: 'Liquid Emotions', source: 'exchange' },
  { type: 'Breach', label: 'Breach Catalysts', source: 'exchange' },
  { type: 'Verisium', label: 'Verisium', source: 'exchange' },
  { type: 'Forgemarks', label: 'Forgemarks', source: 'exchange' },
  { type: 'UniqueWeapons', label: 'Unique Weapons', source: 'stash' },
  { type: 'UniqueArmours', label: 'Unique Armours', source: 'stash' },
  { type: 'UniqueAccessories', label: 'Unique Accessories', source: 'stash' },
  { type: 'UniqueFlasks', label: 'Unique Flasks', source: 'stash' },
  { type: 'UniqueCharms', label: 'Unique Charms', source: 'stash' },
  { type: 'UniqueJewels', label: 'Unique Jewels', source: 'stash' },
  { type: 'UniqueTablets', label: 'Unique Tablets', source: 'stash' },
  { type: 'PrecursorTablets', label: 'Precursor Tablets', source: 'stash' }
]

const cache = new Map<string, PriceTable>()
let leagueCache: { at: number; leagues: NinjaLeague[] } | null = null

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`poe.ninja returned HTTP ${res.status} for ${new URL(url).pathname}`)
  return res.json()
}

export async function leagues(): Promise<NinjaLeague[]> {
  if (leagueCache && Date.now() - leagueCache.at < TTL) return leagueCache.leagues
  const j = await getJson(`${BASE}/data/index-state`)
  const map = (arr: any[], current: boolean): NinjaLeague[] =>
    (arr ?? []).map((l) => ({ name: l.name, displayName: l.displayName ?? l.name, hardcore: Boolean(l.hardcore), current }))
  const list = [...map(j.economyLeagues, true), ...map(j.oldEconomyLeagues, false)]
  leagueCache = { at: Date.now(), leagues: list }
  return list
}

/** The configured league, or the current softcore challenge league when none is set. */
export async function activeLeague(configured: string): Promise<string> {
  if (configured.trim()) return configured.trim()
  const list = await leagues()
  const pick = list.find((l) => l.current && !l.hardcore && !/standard|early access/i.test(l.name)) ?? list.find((l) => l.current)
  if (!pick) throw new Error('Could not determine the current league; set one in Settings')
  return pick.name
}

export async function category(league: string, type: string, force = false): Promise<PriceTable> {
  const cat = CATEGORIES.find((c) => c.type === type)
  if (!cat) throw new Error(`Unknown category ${type}`)
  const key = `${league}|${type}`
  const hit = cache.get(key)
  if (hit && !force && Date.now() - hit.fetchedAt < TTL) return hit

  const path = cat.source === 'exchange' ? 'economy/exchange/current/overview' : 'economy/stash/current/item/overview'
  const j = await getJson(`${BASE}/${path}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`)
  const table: PriceTable = { league, type, fetchedAt: Date.now(), ...rates(j.core), lines: cat.source === 'exchange' ? exchangeLines(j, type) : stashLines(j, type) }
  table.lines.forEach((l) => (l.exaltedValue = l.primaryValue * table.exaltedPerPrimary))
  table.lines.sort((a, b) => b.primaryValue - a.primaryValue)
  cache.set(key, table)
  return table
}

/** Normalise core.rates so we always know exalted-per-primary and the primary's name. */
function rates(core: any): Pick<PriceTable, 'primary' | 'exaltedPerPrimary' | 'divineInExalted'> {
  const primary: string = core?.primary ?? 'divine'
  const r = core?.rates ?? {}
  const exaltedPerPrimary = primary === 'exalted' ? 1 : Number(r.exalted) || 0
  // If primary is exalted, rates.divine is divines-per-exalted.
  const divineInExalted = primary === 'divine' ? exaltedPerPrimary : r.divine ? 1 / Number(r.divine) : 0
  return { primary, exaltedPerPrimary, divineInExalted }
}

function exchangeLines(j: any, type: string): PriceLine[] {
  const items = new Map<string, any>((j.items ?? []).map((i: any) => [i.id, i]))
  return (j.lines ?? [])
    .map((l: any): PriceLine | null => {
      const it = items.get(l.id)
      if (!it || !Number.isFinite(l.primaryValue)) return null
      return {
        id: l.id,
        name: it.name,
        category: type,
        primaryValue: l.primaryValue,
        exaltedValue: 0,
        icon: it.image,
        change: l.sparkline?.totalChange ?? null,
        volume: l.volumePrimaryValue
      }
    })
    .filter(Boolean) as PriceLine[]
}

function stashLines(j: any, type: string): PriceLine[] {
  return (j.lines ?? [])
    .filter((l: any) => Number.isFinite(l.primaryValue))
    .map(
      (l: any): PriceLine => ({
        id: String(l.detailsId ?? l.id),
        name: l.name,
        baseType: l.baseType,
        variant: l.itemId && l.itemId !== `${l.name} ${l.baseType}` ? l.itemId : undefined,
        corrupted: Boolean(l.corrupted),
        category: type,
        primaryValue: l.primaryValue,
        exaltedValue: 0,
        icon: l.icon,
        change: l.sparkLine?.totalChange ?? null,
        volume: l.listingCount
      })
    )
}

export interface PriceIndex {
  league: string
  divineInExalted: number
  /** Lowercased "name" for stackables, "name|basetype" for uniques -> exalted each. */
  byKey: Map<string, PriceLine>
  categories: number
  failed: string[]
}

/** Every category merged into one lookup, used for stash valuation. */
export async function priceIndex(league: string): Promise<PriceIndex> {
  const byKey = new Map<string, PriceLine>()
  const failed: string[] = []
  let divineInExalted = 0
  // A few at a time, to be polite to poe.ninja.
  for (let i = 0; i < CATEGORIES.length; i += 4) {
    const batch = CATEGORIES.slice(i, i + 4)
    const results = await Promise.allSettled(batch.map((c) => category(league, c.type)))
    results.forEach((r, k) => {
      if (r.status === 'rejected') return failed.push(batch[k].label)
      divineInExalted ||= r.value.divineInExalted
      for (const line of r.value.lines) {
        const key = line.baseType ? `${line.name}|${line.baseType}`.toLowerCase() : line.name.toLowerCase()
        const prev = byKey.get(key)
        // For uniques with several variants, keep the plain (uncorrupted, base) listing.
        if (!prev || (prev.variant && !line.variant) || (prev.corrupted && !line.corrupted)) byKey.set(key, line)
      }
    })
  }
  // Exalted / Divine themselves are the units; make sure they price correctly.
  if (divineInExalted) {
    // Keep what poe.ninja sent for them (icon, change, volume); only the values are pinned.
    byKey.set('exalted orb', { id: 'exalted', name: 'Exalted Orb', category: 'Currency', change: null, ...byKey.get('exalted orb'), primaryValue: divineInExalted ? 1 / divineInExalted : 0, exaltedValue: 1 })
    byKey.set('divine orb', { id: 'divine', name: 'Divine Orb', category: 'Currency', change: null, ...byKey.get('divine orb'), primaryValue: 1, exaltedValue: divineInExalted })
  }
  return { league, divineInExalted, byKey, categories: CATEGORIES.length - failed.length, failed }
}
