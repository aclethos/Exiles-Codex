// Matches copied mod lines to the trade site's stat ids, so "search similar" can fill the query.
// The stat list is public (pathofexile.com/api/trade2/data/stats) and cached for three days.
import { readJson, writeJson } from '../store'
import { USER_AGENT } from '../../shared/brand'

const URL = 'https://www.pathofexile.com/api/trade2/data/stats'
const FILE = 'trade-stats.json'
const MAX_AGE = 3 * 24 * 3600 * 1000
const UA = USER_AGENT

interface Cache {
  at: number
  groups: Record<string, { id: string; text: string }[]>
}

// The tag the game puts after a mod line, and the trade stat group it belongs to.
const KINDS: Record<string, string> = {
  implicit: 'Implicit',
  rune: 'Augment',
  augmented: 'Augment',
  enchant: 'Enchant',
  crafted: 'Crafted',
  desecrated: 'Desecrated',
  fractured: 'Fractured',
  explicit: 'Explicit'
}

let index: Map<string, Map<string, string>> | null = null
let loading: Promise<void> | null = null

export const normalise = (t: string) =>
  t
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\+#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

async function load(): Promise<void> {
  let cache = readJson<Cache | null>(FILE, null)
  if (!cache || Date.now() - cache.at > MAX_AGE) {
    try {
      const r = await fetch(URL, { headers: { 'User-Agent': UA } })
      if (!r.ok) throw new Error(`trade stats ${r.status}`)
      const j = (await r.json()) as { result: { label: string; entries: { id: string; text: string }[] }[] }
      cache = { at: Date.now(), groups: Object.fromEntries(j.result.map((g) => [g.label, g.entries.map((e) => ({ id: e.id, text: e.text }))])) }
      writeJson(FILE, cache)
    } catch (e) {
      if (!cache) throw e // keep using an old list when offline
    }
  }
  index = new Map()
  for (const [label, entries] of Object.entries(cache.groups)) {
    const m = new Map<string, string>()
    for (const e of entries) if (!m.has(normalise(e.text))) m.set(normalise(e.text), e.id)
    index.set(label, m)
  }
}

export async function ready(): Promise<void> {
  if (index) return
  loading ??= load().finally(() => (loading = null))
  await loading
}

/** The ids of explicit stats whose text starts with this line (some entries carry the item's next lines too). */
export function idsOf(line: string): string[] {
  const key = normalise(line)
  return [...(index?.get('Explicit') ?? [])].filter(([text]) => text === key || text.startsWith(key + ' ')).map(([, id]) => id)
}

/** "+45 to maximum Life (implicit)" -> { id, kind, value: 45 }. Lines with no trade stat give null. */
export function matchStat(line: string): { id: string; kind: string; value?: number } | null {
  if (!index) return null
  const tag = line.match(/\s*\((\w+)\)$/)
  const kind = tag && KINDS[tag[1].toLowerCase()] ? tag[1].toLowerCase() : 'explicit'
  const text = tag && KINDS[tag[1].toLowerCase()] ? line.slice(0, tag.index) : line
  const nums = [...text.matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
  const value = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : undefined
  const key = normalise(text)
  const groups = kind === 'explicit' ? ['Explicit', 'Fractured', 'Desecrated'] : [KINDS[kind]]
  for (const g of groups) {
    const id = index.get(g)?.get(key)
    if (id) return { id, kind, ...(value !== undefined ? { value } : {}) }
  }
  return null
}
