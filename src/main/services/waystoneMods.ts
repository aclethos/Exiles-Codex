// Waystone drawback mods for the warning-list picker, derived from RePoE's mods.min.json
// (about 10 MB, so only the short derived list is kept, refreshed weekly).
import { readJson, writeJson } from '../store'
import { WAYSTONE_MODS } from '../../shared/waystoneMods'
import { pattern } from '../../shared/searchText'
import { rawMods } from './rawMods'

const FILE = 'gamedata-waystonemods.json'
const MAX_AGE = 7 * 24 * 3600 * 1000

async function download(): Promise<string[]> {
  const mods = await rawMods()
  const count = new Map<string, number>()
  let total = 0
  for (const m of Object.values(mods)) {
    if (m.domain !== 'area' || !['prefix', 'suffix'].includes(m.generation_type ?? '')) continue
    if (!(m.spawn_weights ?? []).some((w) => w.weight > 0 && /^map/.test(w.tag))) continue
    total++
    for (const l of (m.text ?? '').split('\n')) {
      const p = pattern(l)
      if (p) count.set(p, (count.get(p) ?? 0) + 1)
    }
  }
  // Lines on many mods are the shared bonuses (more waystones, rarity, pack size), not drawbacks.
  const limit = Math.max(8, total / 10)
  return [...count].filter(([, n]) => n <= limit).map(([p]) => p)
}

let loading: Promise<string[]> | null = null

export function waystoneMods(): Promise<string[]> {
  const c = readJson<{ at: number; mods: string[] } | null>(FILE, null)
  if (c && Date.now() - c.at < MAX_AGE && c.mods.length) return Promise.resolve(c.mods)
  loading ??= download()
    .then((mods) => {
      if (mods.length < 10) throw new Error('too few')
      writeJson(FILE, { at: Date.now(), mods })
      return mods
    })
    .catch(() => c?.mods ?? WAYSTONE_MODS)
    .finally(() => (loading = null))
  return loading
}
