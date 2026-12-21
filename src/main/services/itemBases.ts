// Item bases for the filter loot preview, from RePoE (repoe-fork.github.io/poe2). Only a small
// derived list (name, filter class, drop level, size, base defences) is kept on disk.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dataPath, writeJson } from '../store'
import type { ItemBase } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT
const BASE = 'https://repoe-fork.github.io/poe2'
const FILE = 'gamedata-lootbases.json' // gamedata-bases.json is gameData.ts's raw copy
const MAX_AGE = 24 * 3600 * 1000

interface RawBase {
  name?: string
  item_class?: string
  drop_level?: number
  inventory_width?: number
  inventory_height?: number
  release_state?: string
  properties?: {
    armour?: { min?: number }
    evasion?: { min?: number }
    energy_shield?: { min?: number }
    stack_size?: number
  }
}

// Internal or unused classes that never drop as loot.
const SKIP = /^(Microtransaction|HiddenItem|GiftBox|FishingRod|Heist|Archnemesis|InstanceLocalItem|Pantheon|Incursion|Sentinel|Convention|Atlas|ItemisedSanctum|SanctumSpecialRelic|MemoryLine|UncutSkillGem_OLD|UncutSupportGem_OLD|UncutReservationGem_OLD|PinnacleKey_OLD|SkillGemToken|DivinationCard|BrequelFruit|Delve|Incubator$)/

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`)
  return (await res.json()) as T
}

async function download(): Promise<ItemBase[]> {
  const [bases, classes] = await Promise.all([
    getJson<Record<string, RawBase>>('base_items.min.json'),
    getJson<Record<string, { name?: string }>>('item_classes.min.json')
  ])
  const byName = new Map<string, ItemBase>()
  for (const b of Object.values(bases)) {
    const name = b.name?.trim()
    const cls = b.item_class ? classes[b.item_class]?.name : undefined
    if (!name || !cls || b.release_state !== 'released' || SKIP.test(b.item_class ?? '') || /\[|DNT|UNUSED/.test(name)) continue
    if (byName.has(name)) continue
    const p = b.properties ?? {}
    byName.set(name, {
      name,
      cls,
      drop: b.drop_level ?? 1,
      w: b.inventory_width ?? 1,
      h: b.inventory_height ?? 1,
      armour: p.armour?.min || undefined,
      evasion: p.evasion?.min || undefined,
      es: p.energy_shield?.min || undefined,
      stack: p.stack_size || undefined
    })
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

let loading: Promise<ItemBase[]> | null = null

export function itemBases(): Promise<ItemBase[]> {
  const path = dataPath(FILE)
  const fresh = existsSync(path) && Date.now() - statSync(path).mtimeMs < MAX_AGE
  if (fresh) return Promise.resolve(JSON.parse(readFileSync(path, 'utf8')) as ItemBase[])
  loading ??= download()
    .then((list) => {
      writeJson(FILE, list)
      return list
    })
    .catch((e) => {
      if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as ItemBase[]
      throw new Error(`Couldn't download item data: ${(e as Error).message}`)
    })
    .finally(() => (loading = null))
  return loading
}
