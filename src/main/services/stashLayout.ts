// Where each synced item sits in its public stash tab, for the stash price overlay.
import { readJson, writeJson } from '../store'
import { getSettings } from '../settings'
import { activeLeague, priceIndex } from './ninja'
import type { PublicItem, StashCell, StashLayout, StashOverlayPrefs } from '../../shared/types'

const FILE = 'stash-layout.json'
const PREFS = 'stash-overlay.json'

type Store = Record<string, { syncedAt: number; cells: StashCell[] }>

export async function commitLayout(items: PublicItem[]): Promise<void> {
  const league = await activeLeague(getSettings().league)
  const cells: StashCell[] = items.flatMap((i) =>
    i.x !== undefined && i.y !== undefined ? [{ tab: i.stash, name: i.name, base: i.base, qty: i.qty, x: i.x, y: i.y, w: i.w ?? 1, h: i.h ?? 1 }] : []
  )
  const s = readJson<Store>(FILE, {})
  s[league] = { syncedAt: Date.now(), cells }
  writeJson(FILE, s)
}

export async function layout(): Promise<StashLayout> {
  const league = await activeLeague(getSettings().league)
  const entry = readJson<Store>(FILE, {})[league]
  const cells = entry?.cells ?? []
  let divineInExalted = 0
  if (cells.length) {
    const idx = await priceIndex(league)
    divineInExalted = idx.divineInExalted
    for (const c of cells) {
      const line = (c.base && idx.byKey.get(`${c.name}|${c.base}`.toLowerCase())) || idx.byKey.get(c.name.toLowerCase())
      if (line) {
        c.each = line.exaltedValue
        c.total = line.exaltedValue * c.qty
      }
    }
  }
  return { league, syncedAt: entry?.syncedAt ?? null, tabs: [...new Set(cells.map((c) => c.tab))].sort(), cells, divineInExalted }
}

export function prefs(): StashOverlayPrefs {
  return { tab: '', grid: 12, minValue: 1, ...readJson<Partial<StashOverlayPrefs>>(PREFS, {}) }
}

export function setPrefs(p: StashOverlayPrefs): StashOverlayPrefs {
  const clean: StashOverlayPrefs = { tab: String(p.tab ?? '').slice(0, 60), grid: p.grid === 24 ? 24 : 12, minValue: Math.max(0, Number(p.minValue) || 0) }
  writeJson(PREFS, clean)
  return clean
}
