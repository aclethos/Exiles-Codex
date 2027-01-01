// The Search Builder's mod lists (waystones, tablets, gear, relics), refreshed weekly from RePoE's
// game data. shared/searchMods.json is the same list as of 2026-12-31, for when that can't be reached.
import { readJson, writeJson } from '../store'
import { searchData, type SearchData, type SearchKind } from '../../shared/searchText'
import bundled from '../../shared/searchMods.json'
import { rawMods } from './rawMods'

const FILE = 'gamedata-searchmods.json'
const MAX_AGE = 7 * 24 * 3600 * 1000
const FORMAT = 1 // raise when searchData's result changes shape

const KINDS: SearchKind[] = ['way', 'tab', 'gear', 'relic']
let loading: Promise<SearchData> | null = null

export function searchMods(): Promise<SearchData> {
  const c = readJson<{ format: number; at: number; data: SearchData } | null>(FILE, null)
  const saved = c?.format === FORMAT ? c : null
  if (saved && Date.now() - saved.at < MAX_AGE) return Promise.resolve(saved.data)
  loading ??= rawMods()
    .then((raw) => {
      const data = searchData(raw)
      // A changed file format would give an empty or tiny list; keep the last good one then.
      if (KINDS.some((k) => data[k].mods.length < 10)) throw new Error('too few')
      writeJson(FILE, { format: FORMAT, at: Date.now(), data })
      return data
    })
    .catch(() => saved?.data ?? (bundled as SearchData))
    .finally(() => (loading = null))
  return loading
}
