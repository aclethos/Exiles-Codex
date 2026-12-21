// Import builds from URLs (Maxroll planners, raw .build links), pasted JSON, or .build files
// downloaded in the browser (e.g. Mobalytics' build download).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { createBuild, validateBuild } from './builds'
import { fetchPlanner, plannerIdFrom, plannerToBuilds } from './maxroll'
import { fetchMobalyticsBuilds } from './mobalytics'
import { watchDir } from './fsutil'
import type { BuildImportResult, BuildSummary } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT

export function importFromText(text: string): BuildSummary {
  let data: unknown
  try {
    data = JSON.parse(text.trim().replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('That is not valid .build JSON')
  }
  return createBuild(validateBuild(data))
}

export async function importFromUrl(raw: string): Promise<BuildImportResult> {
  const url = new URL(raw.trim())
  if (url.protocol !== 'https:') throw new Error('Only https URLs are supported')
  const host = url.hostname.replace(/^www\./, '')

  if (host === 'maxroll.gg') {
    const { id, profile } = await plannerIdFrom(url)
    const planner = await fetchPlanner(id)
    const link = `https://maxroll.gg/poe2/planner/${id}`
    const { builds, notes } = await plannerToBuilds(planner, link, profile)
    return { builds: builds.map((b) => createBuild(b)), notes }
  }
  if (host === 'mobalytics.gg') {
    const builds = await fetchMobalyticsBuilds(url)
    return { builds: builds.map((b) => createBuild(validateBuild(b))), notes: [] }
  }

  // Generic: a direct link to a .build JSON file.
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`)
  const build = validateBuild(await res.json())
  build.link ??= url.toString()
  return { builds: [createBuild(build)], notes: [] }
}

// ---- Auto-import of .build files that land in Downloads ----

/** Imports .build files that appear in Downloads after this starts (never ones already there). */
export function watchDownloads(onImported: (b: BuildSummary) => void, onError: (msg: string) => void): () => void {
  const dir = app.getPath('downloads')
  if (!existsSync(dir)) return () => {}
  const isBuild = (f: string) => f.toLowerCase().endsWith('.build')
  const seen = new Map(readdirSync(dir).filter(isBuild).map((f) => [f, statSync(join(dir, f)).mtimeMs]))
  return watchDir(dir, isBuild, () => {
    for (const f of readdirSync(dir).filter(isBuild)) {
      const full = join(dir, f)
      let mtime = 0
      try {
        mtime = statSync(full).mtimeMs
      } catch {
        continue // still being written or already gone
      }
      if (seen.get(f) === mtime) continue
      seen.set(f, mtime)
      try {
        onImported(importFromText(readFileSync(full, 'utf8')))
      } catch (e) {
        onError(`${f}: ${(e as Error).message}`)
      }
    }
  })
}
