// Endgame castles (Conquerors of Wraeclast league). Public JSON from GGG, no login:
//   https://web.poecdn.com/api/endgame-castles/<league>
// -> { data: [{ index, block_x, block_y, captured, faction, account, relative_strength, commanders,
//               adjacent_castle_indices, flags }], meta: { last_update } }
// Checked 2026-12-20: 99 castles; other leagues (Standard) return 404.
import type { Castle, CastleMap } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const BASE = 'https://web.poecdn.com/api/endgame-castles/'
const UA = USER_AGENT
const TTL = 5 * 60 * 1000

const cache = new Map<string, CastleMap>()

export async function castles(league: string, force = false): Promise<CastleMap> {
  const hit = cache.get(league)
  if (hit && !force && Date.now() - hit.fetchedAt < TTL) return hit
  const res = await fetch(BASE + encodeURIComponent(league), { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (res.status === 404) throw new Error(`GGG has no castle map for the league "${league}". Pick the castle league above.`)
  if (!res.ok) throw new Error(`The castle feed returned HTTP ${res.status}`)
  const j = (await res.json()) as { data?: any[]; meta?: { last_update?: string } }
  const list: Castle[] = (j.data ?? []).map((c) => ({
    index: Number(c.index),
    x: Number(c.block_x),
    y: Number(c.block_y),
    faction: String(c.faction ?? 'Unknown'),
    account: String(c.account ?? ''),
    strength: Number(c.relative_strength ?? 0),
    commanders: Number(c.commanders ?? 0),
    captured: c.captured ? Date.parse(c.captured) : 0,
    adjacent: Array.isArray(c.adjacent_castle_indices) ? c.adjacent_castle_indices.map(Number) : [],
    flags: c.flags && typeof c.flags === 'object' ? Object.keys(c.flags).filter((k) => c.flags[k]) : []
  }))
  const map: CastleMap = {
    league,
    fetchedAt: Date.now(),
    lastUpdate: j.meta?.last_update ? Date.parse(j.meta.last_update) : 0,
    castles: list
  }
  cache.set(league, map)
  return map
}
