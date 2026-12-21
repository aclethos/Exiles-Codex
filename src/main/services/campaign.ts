// Campaign checklist ticks, kept per character (the character name comes from the game log).
import { readJson, writeJson } from '../store'
import type { CampaignProgress } from '../../shared/types'

const FILE = 'campaign.json'
type Store = Record<string, string[]>

export function progress(character: string): CampaignProgress {
  const s = readJson<Store>(FILE, {})
  return { character, done: s[character] ?? [], characters: Object.keys(s).filter((k) => k && s[k].length) }
}

export function toggle(character: string, id: string): CampaignProgress {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('Bad checklist id')
  const s = readJson<Store>(FILE, {})
  const list = new Set(s[character] ?? [])
  if (list.has(id)) list.delete(id)
  else list.add(id)
  s[character] = [...list]
  writeJson(FILE, s)
  return progress(character)
}
