// RePoE's list of every mod in the game (about 10 MB). Its users keep only their own short lists on
// disk; when two of them refresh at once, they share one download.
import { USER_AGENT } from '../../shared/brand'
import type { RawMod } from '../../shared/searchText'

const URL = 'https://repoe-fork.github.io/poe2/mods.min.json'

let loading: Promise<Record<string, RawMod>> | null = null

export function rawMods(): Promise<Record<string, RawMod>> {
  loading ??= fetch(URL, { headers: { 'User-Agent': USER_AGENT } })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json() as Promise<Record<string, RawMod>>
    })
    .finally(() => (loading = null))
  return loading
}
