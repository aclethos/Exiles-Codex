// User-named folders for filters ("Leveling", "Juiced maps"…), for local filters and followed
// online ones. Kept in the app's own data; the filter files themselves are never moved.
import { readJson, writeJson } from '../store'
import { listFilters, listOnline } from './filters'
import type { FilterFolders, FolderSet } from '../../shared/types'

const FILE = 'filter-folders.json'
const MAX = 40
const empty = (): FolderSet => ({ folders: [], assign: {} })

function prune(s: FolderSet | undefined, keys: Set<string>): FolderSet {
  const folders = Array.isArray(s?.folders) ? s.folders : []
  const known = new Set(folders)
  const assign = Object.fromEntries(Object.entries(s?.assign ?? {}).filter(([k, f]) => keys.has(k) && known.has(f)))
  return { folders, assign }
}

export function getFolders(): FilterFolders {
  const c = readJson<Partial<FilterFolders>>(FILE, {})
  return {
    local: prune(c.local, new Set(listFilters().map((f) => f.file))),
    online: prune(c.online, new Set(listOnline().map((f) => f.id)))
  }
}

function clean(s: FolderSet | undefined): FolderSet {
  if (!s) return empty()
  const folders = [...new Set((Array.isArray(s.folders) ? s.folders : []).map((x) => String(x).trim().slice(0, MAX)).filter(Boolean))]
  const assign: Record<string, string> = {}
  for (const [k, f] of Object.entries(s.assign ?? {})) if (typeof f === 'string' && folders.includes(f)) assign[String(k)] = f
  return { folders, assign }
}

export function setFolders(next: FilterFolders): FilterFolders {
  if (!next || typeof next !== 'object') throw new Error('Bad folders')
  writeJson(FILE, { local: clean(next.local), online: clean(next.online) })
  return getFolders()
}
