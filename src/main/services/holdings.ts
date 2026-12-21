// What the player holds, per league: stacks recorded by copying them in game (Ctrl+C) while
// "Record stacks" is on in Wealth. Each copy sets that item's count (the game copies the whole
// stack, e.g. "Stack Size: 3,452"), so copying a stack again after it changes updates it.
//
// History: GGG's stash API is PoE1-only, a screen scanner was dropped, and the browser extension
// that read public tabs from the trade site stopped working when PoE2 0.3 moved trade listings
// to Merchant tabs (archived in archive/sync-extension-2026-12-20.zip).
import { readJson, writeJson } from '../store'
import { activeLeague } from './ninja'
import { getSettings } from '../settings'
import type { Holding } from '../../shared/types'

type Store = Record<string, Holding[]> // league -> holdings

const FILE = 'holdings.json'
export const STASH_PREFIX = 'stash:'
const SOURCE = STASH_PREFIX + 'Stash'

async function league(): Promise<string> {
  return activeLeague(getSettings().league)
}

function load(): Store {
  return readJson<Store>(FILE, {})
}

const key = (h: { item: string; base?: string }) => `${h.item}\u0000${h.base ?? ''}`.toLowerCase()

export async function listHoldings(): Promise<Holding[]> {
  // Only recorded stacks count. Older data (screen scanner, public-tab sync) is ignored.
  return (load()[await league()] ?? []).filter((h) => h.source.startsWith(STASH_PREFIX)).sort((a, b) => a.item.localeCompare(b.item))
}

/** Set one item's count from a copied stack. Returns the count it had before, if any. */
export async function recordStack(item: string, qty: number, base?: string): Promise<{ prev?: number }> {
  const name = item.trim()
  if (!name || !Number.isFinite(qty) || qty <= 0) throw new Error('Nothing to record')
  const lg = await league()
  const store = load()
  const list = (store[lg] ?? []).filter((h) => h.source.startsWith(STASH_PREFIX))
  const k = key({ item: name, base })
  const old = list.find((h) => key(h) === k)
  const next: Holding = { item: name, qty: Math.min(Math.floor(qty), 10_000_000), source: SOURCE, updatedAt: Date.now(), ...(base ? { base } : {}) }
  store[lg] = [...list.filter((h) => key(h) !== k), next]
  writeJson(FILE, store)
  return old ? { prev: old.qty } : {}
}

export async function removeHolding(item: string, base?: string): Promise<Holding[]> {
  const lg = await league()
  const store = load()
  const k = key({ item, base })
  store[lg] = (store[lg] ?? []).filter((h) => h.source.startsWith(STASH_PREFIX) && key(h) !== k)
  writeJson(FILE, store)
  return listHoldings()
}

export async function clearHoldings(): Promise<void> {
  const store = load()
  store[await league()] = []
  writeJson(FILE, store)
}
