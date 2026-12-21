// BuildPlanner .build files: plain JSON in <Documents>/My Games/Path of Exile 2/BuildPlanner.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { shell } from 'electron'
import { getSettings } from '../settings'
import { backup, safeName, watchDir } from './fsutil'
import type { BuildFile, BuildSummary } from '../../shared/types'

const EXT = '.build'
// The game truncates build names (and file names) to 40 characters.
const MAX_NAME = 40

export function buildsDir(): string {
  return join(getSettings().gameDocsDir, 'BuildPlanner')
}

function summarize(file: string): BuildSummary {
  const full = join(buildsDir(), file)
  const st = statSync(full)
  const base = { file, name: file.slice(0, -EXT.length), passiveCount: 0, skillCount: 0, mtime: st.mtimeMs, size: st.size }
  try {
    const b = JSON.parse(readFileSync(full, 'utf8')) as BuildFile
    return {
      ...base,
      name: b.name || base.name,
      author: b.author,
      ascendancy: b.ascendancy,
      link: b.link,
      passiveCount: b.passives?.length ?? 0,
      skillCount: b.skills?.length ?? 0
    }
  } catch (e) {
    return { ...base, error: `Unreadable: ${(e as Error).message}` }
  }
}

export function listBuilds(): BuildSummary[] {
  const dir = buildsDir()
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(EXT))
    .map(summarize)
    .sort((a, b) => b.mtime - a.mtime)
}

export function readBuild(file: string): BuildFile {
  const name = safeName(file, EXT)
  return JSON.parse(readFileSync(join(buildsDir(), name), 'utf8')) as BuildFile
}

export function validateBuild(data: unknown): BuildFile {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Build must be a JSON object')
  const b = data as BuildFile
  if (typeof b.name !== 'string' || !b.name.trim()) throw new Error('Build needs a "name"')
  for (const key of ['passives', 'skills', 'inventory_slots'] as const) {
    if (b[key] !== undefined && !Array.isArray(b[key])) throw new Error(`"${key}" must be an array`)
  }
  b.skills?.forEach((s, i) => {
    if (typeof s?.id !== 'string') throw new Error(`skills[${i}] needs an "id"`)
  })
  b.name = b.name.slice(0, MAX_NAME)
  return b
}

export function writeBuild(file: string, data: BuildFile): BuildSummary {
  const name = safeName(file, EXT)
  const build = validateBuild(data)
  const dir = buildsDir()
  mkdirSync(dir, { recursive: true })
  const full = join(dir, name)
  backup('builds', full)
  // Game files are minified JSON; match that.
  writeFileSync(full, JSON.stringify(build), 'utf8')
  return summarize(name)
}

export function fileNameFor(name: string): string {
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, MAX_NAME) || 'Untitled'
  let candidate = `${clean}${EXT}`
  let n = 2
  while (existsSync(join(buildsDir(), candidate))) candidate = `${clean.slice(0, MAX_NAME - 3)} ${n++}${EXT}`
  return candidate
}

export function createBuild(data: BuildFile): BuildSummary {
  const build = validateBuild(data)
  return writeBuild(fileNameFor(build.name), build)
}

/** Keeps a copy in the app's backups, then sends the file to the Recycle Bin (restorable). */
export async function removeBuild(file: string): Promise<void> {
  const full = join(buildsDir(), safeName(file, EXT))
  if (!backup('builds', full)) throw new Error('File not found')
  try {
    await shell.trashItem(full)
  } catch {
    rmSync(full) // no Recycle Bin available (rare); the backup copy remains
  }
}

export function watchBuilds(onChange: () => void): () => void {
  return watchDir(buildsDir(), (f) => f.toLowerCase().endsWith(EXT), onChange)
}
