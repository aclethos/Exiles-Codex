// PoE2 game data from RePoE (an open export of the game's own files): the passive tree, to turn
// planner node numbers into the ids .build files use, and base item names. Cached on disk and
// refreshed once a day, so imports keep working offline and follow game patches.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dataPath, writeJson } from '../store'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT
const BASE = 'https://repoe-fork.github.io/poe2'
const MAX_AGE = 24 * 3600 * 1000

export interface TreeNode {
  hash: number
  id: string // what .build files use, e.g. "energy_shield15"
  name: string
  ascendancy?: string
  isAscendancyStart: boolean
  isAttribute: boolean
}

export async function cached<T>(file: string, url: string): Promise<T> {
  const path = dataPath(file)
  const fresh = existsSync(path) && Date.now() - statSync(path).mtimeMs < MAX_AGE
  if (!fresh) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as T
      writeJson(file, data)
      return data
    } catch (e) {
      if (!existsSync(path)) throw new Error(`Couldn't download game data (${url}): ${(e as Error).message}`)
      // Offline: fall back to the last copy.
    }
  }
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

let tree: Promise<Map<number, TreeNode>> | null = null
let treeLoadedAt = 0

export function passiveTree(): Promise<Map<number, TreeNode>> {
  if (!tree || Date.now() - treeLoadedAt > MAX_AGE) {
    treeLoadedAt = Date.now()
    tree = cached<{ passives: Record<string, Record<string, unknown>> }>('gamedata-tree.json', `${BASE}/passive_skill_trees/Default.min.json`)
      .then((t) => {
        const map = new Map<number, TreeNode>()
        for (const p of Object.values(t.passives)) {
          const hash = Number(p.hash)
          if (!Number.isFinite(hash) || typeof p.id !== 'string') continue
          map.set(hash, {
            hash,
            id: p.id,
            name: String(p.name ?? ''),
            ascendancy: typeof p.ascendancy === 'string' ? p.ascendancy : undefined,
            isAscendancyStart: Boolean(p.is_ascendancy_starting_node),
            isAttribute: (p.stats as Record<string, unknown> | undefined)?.['display_passive_attribute_text'] !== undefined
          })
        }
        return map
      })
      .catch((e) => {
        tree = null
        throw e
      })
  }
  return tree
}

let bases: Promise<Map<string, string>> | null = null

/** Metadata path -> base item name, e.g. Metadata/Items/Belts/FourBelt10 -> "Utility Belt". */
export function baseItemNames(): Promise<Map<string, string>> {
  bases ??= cached<Record<string, { name?: string }>>('gamedata-bases.json', `${BASE}/base_items.min.json`)
    .then((b) => new Map(Object.entries(b).flatMap(([path, v]) => (v?.name ? [[path, v.name] as [string, string]] : []))))
    .catch((e) => {
      bases = null
      throw e
    })
  return bases
}
