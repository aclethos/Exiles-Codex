// The official "Popular Item Filters" list (pathofexile.com/item-filter/ladder), and direct
// downloads of NeverSink's filters from his public, MIT-licensed GitHub repository.
//
// Filters by other authors can't be downloaded here: their text is only shown to logged-in
// accounts. Following one on the website makes the game download it into OnlineFilters/,
// and the app picks it up from there.
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { backup } from './fsutil'
import { filtersDir } from './filters'
import { NEVERSINK_LEVELS, type LadderEntry, type NeverSinkStyle } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT
const SITE = 'https://www.pathofexile.com'
const LADDER = `${SITE}/item-filter/ladder/follower/type/PoE2`
const NS_RAW = 'https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main/'
const NS_LEVELS: string[] = NEVERSINK_LEVELS.map(([key]) => key)
const NS_SOUNDS = ['12leveling.mp3', '1maybevaluable.mp3', '2currency.mp3', '3uniques.mp3', '4maps.mp3', '5highmaps.mp3', '6veryvaluable.mp3', '7chancing.mp3', 'placeholder.mp3']

let cache: { at: number; rows: LadderEntry[] } | null = null

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim()

export async function ladder(): Promise<LadderEntry[]> {
  if (cache && Date.now() - cache.at < 30 * 60 * 1000) return cache.rows
  const res = await fetch(LADDER, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`pathofexile.com answered HTTP ${res.status}`)
  const html = await res.text()
  const rows: LadderEntry[] = []
  for (const tr of html.match(/<tr class="entry[^"]*">[\s\S]*?<\/tr>/g) ?? []) {
    const td = [...tr.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => m[1])
    const link = td[1]?.match(/href="(\/item-filter\/[A-Za-z0-9]+)"/)?.[1]
    if (td.length < 6 || !link) continue
    const name = decode(td[1])
    const author = decode(td[2])
    const ns = /^NeverSink#/.test(author) ? name.match(/^NeverSink-(\d)/i)?.[1] : undefined
    rows.push({
      rank: Number(decode(td[0])) || rows.length + 1,
      name,
      author,
      version: decode(td[3]),
      followers: Number(decode(td[4]).replace(/\D/g, '')) || 0,
      copies: Number(decode(td[5]).replace(/\D/g, '')) || 0,
      url: SITE + link,
      neversink: ns != null ? NS_LEVELS[Number(ns)] : undefined
    })
  }
  if (!rows.length) throw new Error("Couldn't read the popular filters list (the page layout may have changed)")
  cache = { at: Date.now(), rows }
  return rows
}

async function get(path: string): Promise<Response> {
  const url = NS_RAW + path.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status} for ${path}`)
  return res
}

const latest = new Map<string, { at: number; version: string }>()
/** The version getNeverSink would download now (the website's list can lag behind it). */
export async function neverSinkVersion(level: string): Promise<string> {
  if (!NS_LEVELS.includes(level)) throw new Error(`Unknown strictness ${level}`)
  const old = latest.get(level)
  if (old && Date.now() - old.at < 10 * 60 * 1000) return old.version
  const url = NS_RAW + encodeURIComponent(`NeverSink's filter 2 - ${level}.filter`)
  const res = await fetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-2000' } }) // just the header
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`)
  const version = (await res.text()).match(/^#\s*VERSION:\s*(\S+)/m)?.[1]
  if (!version) throw new Error("Couldn't read the newest version number")
  latest.set(level, { at: Date.now(), version })
  return version
}

/**
 * Save NeverSink's filter into the game's filter folder. Returns { exists } instead of writing
 * when the file is already there and overwrite is false (the old one is backed up otherwise).
 */
export async function getNeverSink(level: string, style: NeverSinkStyle, overwrite: boolean): Promise<{ file: string; version?: string } | { exists: string }> {
  if (!NS_LEVELS.includes(level)) throw new Error(`Unknown strictness ${level}`)
  const s = style.toLowerCase()
  const file = style === 'Default' ? `NeverSink's filter 2 - ${level}.filter` : `NeverSink's filter 2 - ${level} (${s}).filter`
  const full = join(filtersDir(), file)
  if (existsSync(full) && !overwrite) return { exists: file }
  const src = style === 'Default' ? `NeverSink's filter 2 - ${level}.filter` : `(STYLE) ${style.toUpperCase()}/NeverSink's filter 2 - ${level} (${s}) .filter`
  const text = await (await get(src)).text()
  if (!/^\s*(Show|Hide)\b/m.test(text)) throw new Error('The download did not look like a filter')
  // The custom-sounds style plays mp3 files that must sit next to the filter.
  if (style === 'CustomSounds') {
    for (const mp3 of NS_SOUNDS) {
      const dest = join(filtersDir(), mp3)
      if (existsSync(dest)) continue
      writeFileSync(dest, Buffer.from(await (await get(`(STYLE) CUSTOMSOUNDS/${mp3}`)).arrayBuffer()))
    }
  }
  backup('filters', full)
  writeFileSync(full, text, 'utf8')
  return { file, version: text.match(/^#\s*VERSION:\s*(\S+)/m)?.[1] }
}
