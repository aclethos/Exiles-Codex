// Quick search: the same search "Search trade" opens, asked of the official trade API so the
// cheapest listings show in the popup. Uses the app's own honest User-Agent and keeps to the
// limits the API reports in its X-Rate-Limit headers (it refuses rather than queue).
import type { QuickListing, QuickResult } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT
const API = 'https://www.pathofexile.com/api/trade2'
const SHOW = 10

type Rule = { max: number; period: number; penalty: number }
interface Limiter {
  rules: Rule[]
  times: number[]
  blockedUntil: number
}
// Until the first answer says otherwise, assume the search limits seen when this was written.
const limits: Record<'search' | 'fetch', Limiter> = {
  search: { rules: [{ max: 5, period: 10, penalty: 60 }, { max: 15, period: 60, penalty: 300 }, { max: 30, period: 300, penalty: 1800 }], times: [], blockedUntil: 0 },
  fetch: { rules: [{ max: 12, period: 4, penalty: 10 }, { max: 16, period: 12, penalty: 300 }], times: [], blockedUntil: 0 }
}

/** Seconds to wait before this kind of request is within every rule (0 = go now). */
function waitFor(kind: keyof typeof limits): number {
  const l = limits[kind]
  const now = Date.now()
  let wait = Math.max(0, l.blockedUntil - now)
  for (const r of l.rules) {
    const inWindow = l.times.filter((t) => now - t < r.period * 1000)
    // keep one request spare under every limit
    if (inWindow.length >= Math.max(1, r.max - 1)) wait = Math.max(wait, inWindow[0] + r.period * 1000 - now)
  }
  return Math.ceil(wait / 1000)
}

function learn(kind: keyof typeof limits, res: Response): void {
  const l = limits[kind]
  const rules = res.headers.get('x-rate-limit-ip')
  if (rules) {
    const parsed = rules.split(',').map((x) => x.split(':').map(Number)).filter((x) => x.length === 3 && x.every((n) => n > 0))
    if (parsed.length) l.rules = parsed.map(([max, period, penalty]) => ({ max, period, penalty }))
  }
  // The server's own count: if it says a rule is at its limit, don't go again until it clears.
  const state = res.headers.get('x-rate-limit-ip-state')
  if (state) {
    state.split(',').forEach((x, i) => {
      const [hits, period, blocked] = x.split(':').map(Number)
      if (blocked > 0) l.blockedUntil = Math.max(l.blockedUntil, Date.now() + blocked * 1000)
      const rule = l.rules[i]
      if (rule && hits >= rule.max) l.blockedUntil = Math.max(l.blockedUntil, Date.now() + period * 1000)
    })
  }
  const retry = Number(res.headers.get('retry-after'))
  if (retry > 0) l.blockedUntil = Math.max(l.blockedUntil, Date.now() + retry * 1000)
}

async function call(kind: keyof typeof limits, url: string, init: RequestInit = {}): Promise<any> {
  const wait = waitFor(kind)
  if (wait > 0) throw new Error(`The trade site allows only a few searches a minute. Try again in ${wait}s.`)
  limits[kind].times.push(Date.now())
  limits[kind].times = limits[kind].times.slice(-60)
  const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) } })
  learn(kind, res)
  if (res.status === 429) throw new Error(`The trade site asked us to slow down. Try again in ${waitFor(kind) || 60}s.`)
  const text = await res.text()
  let j: any
  try {
    j = JSON.parse(text)
  } catch {
    throw new Error(`The trade site didn't answer (${res.status}). Use Search trade instead.`)
  }
  if (!res.ok || j.error) throw new Error(j.error?.message ?? `Trade site error ${res.status}`)
  return j
}

export async function quickSearch(league: string, q: object): Promise<QuickResult> {
  const lg = encodeURIComponent(league)
  const s = await call('search', `${API}/search/poe2/${lg}`, { method: 'POST', body: JSON.stringify(q) })
  const ids: string[] = s.result ?? []
  const url = `https://www.pathofexile.com/trade2/search/poe2/${lg}/${s.id}`
  if (!ids.length) return { total: s.total ?? 0, listings: [], url }
  const f = await call('fetch', `${API}/fetch/${ids.slice(0, SHOW).join(',')}?query=${s.id}`)
  const listings: QuickListing[] = (f.result ?? [])
    .filter(Boolean)
    .map((x: any) => ({
      amount: x.listing?.price?.amount ?? null,
      currency: x.listing?.price?.currency ?? '',
      indexed: x.listing?.indexed ? Date.parse(x.listing.indexed) : 0,
      seller: x.listing?.account?.lastCharacterName ?? x.listing?.account?.name ?? '',
      online: Boolean(x.listing?.account?.online),
      ilvl: x.item?.ilvl,
      corrupted: Boolean(x.item?.corrupted)
    }))
  return { total: s.total ?? ids.length, listings, url }
}
