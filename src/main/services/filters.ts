// Item filters: *.filter files in <Documents>/My Games/Path of Exile 2, plus the read-only copies
// the game keeps of filters followed on pathofexile.com (OnlineFilters/<id>).
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { shell } from 'electron'
import { getSettings } from '../settings'
import { backup, safeName, watchDir } from './fsutil'
import { matchItem, parseFilter, withoutMinimal } from '../../shared/filterModel'
import type { FilterBlock, FilterSample, FilterSummary, OnlineFilterSummary } from '../../shared/types'

const EXT = '.filter'
const CONFIG = 'poe2_production_Config.ini'

export function filtersDir(): string {
  return getSettings().gameDocsDir
}
const dir = filtersDir
const onlineDir = () => join(dir(), 'OnlineFilters')

/** The game stores the selected filter as item_filter=<file name or online id> in its config. */
export function activeFilterName(): string | null {
  const ini = join(dir(), CONFIG)
  if (!existsSync(ini)) return null
  const m = readFileSync(ini, 'utf8').match(/^item_filter=(.*)$/m)
  return m ? m[1].trim() : null
}

function isActive(active: string | null, file: string): boolean {
  if (!active) return false
  return active === file || active === file.slice(0, -EXT.length)
}

// What the list shows of each file's contents, read again only when the file changes.
interface Peek {
  key: string
  sample: FilterSample[]
  neversink?: FilterSummary['neversink']
}
const peeks = new Map<string, Peek>()
const ORBS = ['Divine Orb', 'Exalted Orb', 'Regal Orb']

function peek(full: string, st: { mtimeMs: number; size: number }): Peek {
  const key = `${st.mtimeMs} ${st.size}`
  const old = peeks.get(full)
  if (old?.key === key) return old
  const p: Peek = { key, sample: [] }
  try {
    const text = readFileSync(full, 'utf8')
    const head = (k: string): string => text.slice(0, 1500).match(new RegExp(`^#\\s*${k}:\\s*(\\S+)`, 'm'))?.[1] ?? ''
    if (/^#\s*NeverSink/m.test(text.slice(0, 500)) && head('VERSION')) p.neversink = { level: head('TYPE'), style: head('STYLE'), version: head('VERSION') }
    const doc = parseFilter(text)
    p.sample = ORBS.map((base) => ({ text: base, style: matchItem(doc, { base, cls: 'Stackable Currency', rarity: 'Normal', ilvl: 75, w: 1, h: 1 }, 75).style }))
  } catch {
    // unreadable: the row just has no sample
  }
  peeks.set(full, p)
  return p
}

export function listFilters(): FilterSummary[] {
  if (!existsSync(dir())) return []
  const active = activeFilterName()
  return readdirSync(dir())
    .filter((f) => f.toLowerCase().endsWith(EXT))
    .map((file) => {
      const st = statSync(join(dir(), file))
      const { sample, neversink } = peek(join(dir(), file), st)
      return { file, sample, neversink, size: st.size, mtime: st.mtimeMs, active: isActive(active, file) }
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || a.file.localeCompare(b.file))
}

export function parseBlocks(text: string): FilterBlock[] {
  const blocks: FilterBlock[] = []
  const lines = text.split(/\r?\n/)
  lines.forEach((l, i) => {
    const m = l.match(/^\s*(Show|Hide|Minimal)\b\s*(?:#\s*(.*))?/)
    if (!m) return
    let comment = m[2]?.trim()
    if (!comment && i > 0) {
      const prev = lines[i - 1].match(/^\s*#\s*(.+)/)
      if (prev) comment = prev[1].trim()
    }
    blocks.push({ line: i + 1, kind: m[1] as FilterBlock['kind'], comment })
  })
  return blocks
}

export function readFilter(file: string): { text: string; blocks: FilterBlock[] } {
  const text = readFileSync(join(dir(), safeName(file, EXT)), 'utf8')
  return { text, blocks: parseBlocks(text) }
}

export function writeFilter(file: string, text: string): FilterSummary {
  const name = safeName(file, EXT)
  const full = join(dir(), name)
  backup('filters', full)
  writeFileSync(full, withoutMinimal(text), 'utf8')
  return listFilters().find((f) => f.file === name)!
}

/** A new filter file; refuses to replace one that exists. */
export function createFilter(file: string, text: string): FilterSummary {
  const name = safeName(file.trim(), EXT)
  if (existsSync(join(dir(), name))) throw new Error(`${name} already exists`)
  writeFileSync(join(dir(), name), withoutMinimal(text), 'utf8')
  return listFilters().find((f) => f.file === name)!
}

/** Delete to the Recycle Bin (with a backup in the app's data first). */
export async function removeFilter(file: string): Promise<void> {
  const full = join(dir(), safeName(file, EXT))
  backup('filters', full)
  try {
    await shell.trashItem(full)
  } catch {
    rmSync(full)
  }
}

function onlineHeader(text: string): Record<string, string> {
  const h: Record<string, string> = {}
  for (const line of text.split(/\r?\n/, 14)) {
    const m = line.match(/^#(\w+):(.*)$/)
    if (m) h[m[1]] = m[2].trim()
  }
  return h
}

export function listOnline(): OnlineFilterSummary[] {
  if (!existsSync(onlineDir())) return []
  const active = activeFilterName()
  return readdirSync(onlineDir())
    .filter((id) => /^[A-Za-z0-9]{4,16}$/.test(id))
    .map((id) => {
      const full = join(onlineDir(), id)
      const st = statSync(full)
      const h = onlineHeader(readFileSync(full, 'utf8').slice(0, 2000))
      return { id, sample: peek(full, st).sample, name: h['name'] || id, version: h['version'], updated: h['lastUpdate'], size: st.size, active: active === id }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function readOnline(id: string): { text: string; name: string } {
  if (!/^[A-Za-z0-9]{4,16}$/.test(id)) throw new Error('Invalid online filter id')
  const text = readFileSync(join(onlineDir(), id), 'utf8')
  return { text, name: onlineHeader(text.slice(0, 2000))['name'] || id }
}

// STUB: the game only re-reads a filter when it is (re)selected under Options > Game.
export function reloadFilter(file: string): string {
  safeName(file, EXT)
  return "Saved. To see it in game, re-select the filter under Options > Game > Item Filter."
}

export function watchFilters(onChange: () => void): () => void {
  // The game saves its filter choice (item_filter=) in its config file, so watch that too.
  const a = watchDir(dir(), (f) => f.toLowerCase().endsWith(EXT) || f.toLowerCase() === CONFIG.toLowerCase(), onChange)
  const b = watchDir(onlineDir(), () => true, onChange)
  return () => {
    a()
    b()
  }
}
