// Play sessions: time, maps run and wealth change, driven by zone changes in the game log.
import { readJson, writeJson } from '../store'
import { history, snapshot } from './wealth'
import type { PlaySession, SessionInfo } from '../../shared/types'
import type { AreaEvent } from './gameLog'

const FILE = 'sessions.json'
const IDLE_END = 45 * 60 * 1000 // a session with no zone change for this long has ended

interface Store {
  current: PlaySession | null
  past: PlaySession[]
}

const load = () => readJson<Store>(FILE, { current: null, past: [] })
const save = (s: Store) => writeJson(FILE, s)

export const isMap = (areaId: string) => /^Map/i.test(areaId)
const isSafe = (areaId: string) => /town|hideout/i.test(areaId)

async function latestWealth(after = 0): Promise<{ ts: number; total: number } | undefined> {
  const h = await history().catch(() => [])
  const last = h.filter((s) => s.ts >= after).pop()
  return last ? { ts: last.ts, total: last.totalExalted } : undefined
}

function finish(s: Store, at: number): void {
  const c = s.current
  if (!c) return
  if (c.inMapSince) c.mapMs += Math.max(0, Math.min(at, c.lastActive + IDLE_END) - c.inMapSince)
  c.inMapSince = undefined
  c.end = at
  s.past.unshift(c)
  s.past = s.past.slice(0, 50)
  s.current = null
}

export async function info(): Promise<SessionInfo> {
  const s = load()
  if (s.current && Date.now() - s.current.lastActive > IDLE_END) {
    finish(s, s.current.lastActive)
    save(s)
  }
  const h = await history().catch(() => [])
  const last = h[h.length - 1]
  return { ...s, latestWealth: last ? { ts: last.ts, total: last.totalExalted } : undefined, divineInExalted: last?.divineInExalted }
}

export async function start(at = Date.now()): Promise<SessionInfo> {
  const s = load()
  if (s.current) finish(s, Date.now())
  s.current = { start: at, lastActive: at, maps: 0, mapMs: 0, seeds: [], startWealth: await latestWealth() }
  save(s)
  return info()
}

export async function stop(): Promise<SessionInfo> {
  const s = load()
  if (s.current) {
    s.current.endWealth = await latestWealth(s.current.start)
    finish(s, Date.now())
    save(s)
  }
  return info()
}

/** Value the stash now (from the stacks recorded in Wealth) and use it as the session's end point. */
export async function takeSnapshot(): Promise<SessionInfo> {
  const snap = await snapshot()
  const s = load()
  if (s.current) {
    const w = { ts: snap.ts, total: snap.totalExalted }
    if (!s.current.startWealth) s.current.startWealth = w
    else s.current.endWealth = w
    save(s)
  }
  return info()
}

export async function clear(): Promise<SessionInfo> {
  const s = load()
  s.past = []
  save(s)
  return info()
}

/** Called for every zone change. Live events start a session on the first map. */
export async function onArea(a: AreaEvent, live: boolean): Promise<boolean> {
  if (!live) return false
  const s = load()
  let c = s.current
  if (c && a.ts - c.lastActive > IDLE_END) {
    finish(s, c.lastActive)
    c = null
  }
  if (!c) {
    if (!isMap(a.areaId)) {
      save(s)
      return false
    }
    s.current = c = { start: a.ts, lastActive: a.ts, maps: 0, mapMs: 0, seeds: [], startWealth: await latestWealth() }
  }
  if (c.inMapSince) {
    c.mapMs += a.ts - c.inMapSince
    c.inMapSince = undefined
  }
  if (isMap(a.areaId)) {
    const key = `${a.areaId}:${a.seed}`
    if (!c.seeds.includes(key)) {
      c.seeds.push(key)
      c.seeds = c.seeds.slice(-40)
      c.maps++
    }
    c.inMapSince = a.ts
  } else if (!isSafe(a.areaId)) {
    // Other areas (campaign zones, boss arenas reached from a map) don't count as map time.
  }
  c.lastActive = a.ts
  save(s)
  return true
}
