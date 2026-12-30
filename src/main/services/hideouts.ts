// Hideout layouts: .hideout files in <Documents>/My Games/Path of Exile 2, where the game looks first.
// Files are copied byte for byte; the game does the importing.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { getSettings } from '../settings'
import { backup, safeName, watchDir } from './fsutil'
import { fetchHideout, parseHideout } from './hideoutFile'
import type { HideoutImport, HideoutSummary } from '../../shared/types'

const EXT = '.hideout'
const isHideout = (f: string): boolean => f.toLowerCase().endsWith(EXT) && !f.startsWith('.')

/** The hideout websites the Play tab links to. */
const SITES: Record<string, string> = {
  pathofhideouts: 'https://pathofhideouts.com/',
  hideoutshowcase: 'https://hideoutshowcase.com/'
}

export const hideoutsDir = (): string => getSettings().gameDocsDir
const downloadsDir = (): string => app.getPath('downloads')

function files(dir: string): string[] {
  try {
    return readdirSync(dir).filter(isHideout)
  } catch {
    return []
  }
}

function summarize(dir: string, file: string): HideoutSummary {
  const full = join(dir, file)
  const base = { file, name: file.slice(0, -EXT.length), mtime: statSync(full).mtimeMs, base: '', total: 0, decorations: [] }
  try {
    return { ...base, ...parseHideout(readFileSync(full)) }
  } catch (e) {
    return { ...base, error: (e as Error).message }
  }
}

export function listHideouts(): HideoutSummary[] {
  return files(hideoutsDir())
    .map((f) => summarize(hideoutsDir(), f))
    .sort((a, b) => b.mtime - a.mtime)
}

/** The file in the game's folder with exactly this content, if there is one. */
function sameAs(data: Buffer): string | undefined {
  return files(hideoutsDir()).find((f) => {
    const full = join(hideoutsDir(), f)
    return statSync(full).size === data.length && readFileSync(full).equals(data)
  })
}

/** Puts a layout in the game's folder under a free name. */
export function importHideout(name: string, data: Buffer): HideoutImport {
  parseHideout(data) // throws if it isn't one
  const dir = hideoutsDir()
  const there = sameAs(data)
  if (there) return { ...summarize(dir, there), already: true }
  let clean =
    name
      .replace(/\.hideout$/i, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[. ]+|[. ]+$/g, '')
      .slice(0, 80)
      .trim() || 'Hideout'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean)) clean = `Hideout ${clean}` // names Windows keeps for itself
  let file = clean + EXT
  for (let n = 2; existsSync(join(dir, file)); n++) file = `${clean} ${n}${EXT}`
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, file), data)
  return summarize(dir, file)
}

export async function importUrl(url: string): Promise<HideoutImport> {
  const { name, data } = await fetchHideout(url)
  return importHideout(name, data)
}

/** Layouts in Downloads that aren't in the game's folder yet. */
export function waitingInDownloads(): HideoutSummary[] {
  return files(downloadsDir())
    .filter((f) => {
      try {
        const data = readFileSync(join(downloadsDir(), f))
        return data.length > 0 && !sameAs(data)
      } catch {
        return false
      }
    })
    .map((f) => summarize(downloadsDir(), f))
    .sort((a, b) => b.mtime - a.mtime)
}

export function importDownload(file: string): HideoutImport {
  return importHideout(file, readFileSync(join(downloadsDir(), safeName(file, EXT))))
}

/** Keeps a copy in the app's backups, then sends the file to the Recycle Bin. */
export async function removeHideout(file: string): Promise<void> {
  const full = join(hideoutsDir(), safeName(file, EXT))
  if (!backup('hideouts', full)) throw new Error('File not found')
  try {
    await shell.trashItem(full)
  } catch {
    rmSync(full)
  }
}

export async function openSite(site: string): Promise<void> {
  if (!Object.hasOwn(SITES, site)) throw new Error('Unknown site')
  await shell.openExternal(SITES[site])
}

/**
 * Watches the game's folder and Downloads. Layouts downloaded while the app runs are imported
 * (unless that is switched off); ones already there only show up as waiting.
 */
export function watchHideouts(onChange: () => void, onImported: (r: HideoutImport | { error: string }) => void): () => void {
  const stamp = (f: string): number => {
    try {
      const st = statSync(join(downloadsDir(), f))
      return st.size ? st.mtimeMs : 0 // browsers make an empty file first
    } catch {
      return 0
    }
  }
  const seen = new Map(files(downloadsDir()).map((f) => [f, stamp(f)]))
  const a = watchDir(hideoutsDir(), isHideout, onChange)
  const tries = new Map<string, number>()
  let retry: NodeJS.Timeout | undefined
  const check = (): void => {
    for (const f of files(downloadsDir())) {
      const at = stamp(f)
      if (!at || seen.get(f) === at) continue
      seen.set(f, at)
      if (!getSettings().importHideouts) continue
      try {
        onImported(importDownload(f))
      } catch (e) {
        // on Windows the browser or the virus scanner can still hold a new file: try again shortly
        if (['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '') && (tries.get(f) ?? 0) < 5) {
          tries.set(f, (tries.get(f) ?? 0) + 1)
          seen.delete(f)
          retry = setTimeout(check, 1000)
          continue
        }
        onImported({ error: `${f}: ${(e as Error).message}` })
      }
    }
    onChange()
  }
  const b = watchDir(downloadsDir(), isHideout, check)
  return () => {
    clearTimeout(retry)
    a()
    b()
  }
}
