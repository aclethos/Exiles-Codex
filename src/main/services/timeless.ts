// Timeless jewels: the player's own corrections (facts about the game, so shared by every build), and the
// trade site's search for a jewel by its number.
import { shell } from 'electron'
import { TIMELESS, type Faction, type TimelessFixes } from '../../shared/timeless'
import { getSettings } from '../settings'
import { readJson, writeJson } from '../store'
import { activeLeague } from './ninja'
import { idsOf, ready } from './tradeStats'

const FILE = 'timeless-fixes.json'
let list: TimelessFixes | null = null
export const fixes = (): TimelessFixes => (list ??= readJson<TimelessFixes>(FILE, {}))

export function fix(key: string, passive: number, to: string): TimelessFixes {
  if (!/^(kalguur|abyss):\d{1,6}:\d{1,6}$/.test(key) || !Number.isInteger(passive)) throw new Error('Not a timeless jewel in a socket')
  const next = { ...fixes() }
  const own = { ...next[key] }
  if (/^(kalguur|abyss)_notable_?\d+$/.test(to)) own[passive] = to
  else delete own[passive]
  if (Object.keys(own).length) next[key] = own
  else delete next[key]
  writeJson(FILE, next)
  return (list = next)
}

/** The trade site's search for this number, by any name on the jewel or one. */
export async function tradeQuery(by: Faction, number: number, who?: string): Promise<object> {
  const kind = TIMELESS[by]
  if (!kind || !Number.isInteger(number) || number < kind.min || number > kind.max) throw new Error('Not a timeless jewel number')
  await ready()
  // the site lists one stat per name, with the number as its value
  const ids = kind.who.filter((w) => !who || w === who).flatMap((w) => idsOf(kind.line('#', w)))
  if (!ids.length) throw new Error('The trade site no longer lists these jewels the way this version knows')
  const stats = [{ type: 'count', value: { min: 1 }, filters: ids.map((id) => ({ id, value: { min: number, max: number } })) }]
  return { query: { status: { option: 'online' }, name: kind.name, type: 'Timeless Jewel', stats }, sort: { price: 'asc' } }
}
export async function openTrade(by: Faction, number: number, who?: string): Promise<void> {
  const q = await tradeQuery(by, number, who)
  const league = await activeLeague(getSettings().league)
  const url = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(q))}`
  // Dev self-test: log the link instead of opening the browser.
  if (process.env['POE_COMPANION_NO_OPEN']) return void console.log('TRADE_URL ' + url)
  await shell.openExternal(url)
}
