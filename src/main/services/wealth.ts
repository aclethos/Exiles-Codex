// Wealth = the stacks recorded by Ctrl+C (holdings.ts), priced with poe.ninja.
import { readJson, writeJson } from '../store'
import { getSettings } from '../settings'
import { activeLeague, priceIndex } from './ninja'
import { listHoldings, STASH_PREFIX } from './holdings'
import type { ValuedItem, WealthSnapshot } from '../../shared/types'

const HISTORY = 'wealth-history.json'

export async function snapshot(): Promise<WealthSnapshot> {
  const league = await activeLeague(getSettings().league)
  const index = await priceIndex(league)
  if (!index.divineInExalted) throw new Error(`poe.ninja has no prices for ${league}`)
  const holdings = await listHoldings()
  if (!holdings.length) throw new Error('Nothing to value yet. Turn on Record stacks in Wealth, then Ctrl+C your currency stacks in game.')

  const snap: WealthSnapshot = { ts: Date.now(), league, totalExalted: 0, divineInExalted: index.divineInExalted, tabs: [], topItems: [], unpriced: 0 }
  const byTab = new Map<string, { value: number; items: number }>()
  const valued: ValuedItem[] = []
  const missing: string[] = []

  for (const h of holdings) {
    const line = (h.base && index.byKey.get(`${h.item}|${h.base}`.toLowerCase())) || index.byKey.get(h.item.toLowerCase())
    const tab = h.source.slice(STASH_PREFIX.length)
    if (!line) {
      snap.unpriced++
      missing.push(h.item)
      continue
    }
    const total = line.exaltedValue * h.qty
    valued.push({ name: h.item, qty: h.qty, each: line.exaltedValue, total, tab, icon: line.icon })
    snap.totalExalted += total
    const t = byTab.get(tab) ?? { value: 0, items: 0 }
    t.value += total
    t.items++
    byTab.set(tab, t)
  }

  snap.tabs = [...byTab].map(([name, t]) => ({ name, ...t }))
  snap.topItems = valued.sort((a, b) => b.total - a.total).slice(0, 25)
  const notes = []
  if (missing.length) notes.push(`No price for: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`)
  if (index.failed.length) notes.push(`poe.ninja categories unavailable: ${index.failed.join(', ')}`)
  if (notes.length) snap.note = notes.join(' · ')

  const history = readJson<WealthSnapshot[]>(HISTORY, [])
  history.push(snap)
  writeJson(HISTORY, history.slice(-1000))
  return snap
}

export async function history(): Promise<WealthSnapshot[]> {
  const league = await activeLeague(getSettings().league).catch(() => getSettings().league)
  return readJson<WealthSnapshot[]>(HISTORY, []).filter((h) => h.league === league)
}

export async function clearHistory(): Promise<void> {
  const league = await activeLeague(getSettings().league)
  writeJson(HISTORY, readJson<WealthSnapshot[]>(HISTORY, []).filter((h) => h.league !== league))
}
