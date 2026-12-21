// User-made build categories ("Bleed", "Poison"…) inside each class. Kept in the app's own data,
// not in the .build files, so the game's files stay exactly as the game writes them.
import { readJson, writeJson } from '../store'
import { listBuilds } from './builds'
import type { BuildCategories } from '../../shared/types'

const FILE = 'build-categories.json'
const MAX = 40

export function getCategories(): BuildCategories {
  const c = readJson<BuildCategories>(FILE, { byClass: {}, assign: {} })
  // Forget builds that no longer exist, and assignments to categories that were removed.
  const files = new Set(listBuilds().map((b) => b.file))
  const all = new Set(Object.values(c.byClass ?? {}).flat())
  const assign = Object.fromEntries(Object.entries(c.assign ?? {}).filter(([f, cat]) => files.has(f) && all.has(cat)))
  return { byClass: c.byClass ?? {}, assign }
}

export function setCategories(next: BuildCategories): BuildCategories {
  if (!next || typeof next !== 'object') throw new Error('Bad categories')
  const byClass: Record<string, string[]> = {}
  for (const [cls, cats] of Object.entries(next.byClass ?? {})) {
    const clean = [...new Set((Array.isArray(cats) ? cats : []).map((s) => String(s).trim().slice(0, MAX)).filter(Boolean))]
    if (clean.length) byClass[String(cls)] = clean
  }
  const assign: Record<string, string> = {}
  for (const [f, cat] of Object.entries(next.assign ?? {})) if (typeof cat === 'string' && cat) assign[String(f)] = cat
  writeJson(FILE, { byClass, assign })
  return getCategories()
}
