// Audio files next to the filters, for CustomAlertSound: list them, and hand one to the editor
// so it can be previewed. Only files inside the filter folder are ever read.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve, sep } from 'node:path'
import { filtersDir } from './filters'

const AUDIO: Record<string, string> = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg' }
// Game folders that never hold filter sounds (and can be large).
const SKIP = new Set(['onlinefilters', 'buildplanner', 'poe2_production', 'localsave', 'eshop', 'etrade', 'filtersearch', 'passivekeywordsearch'])

export function listSounds(): string[] {
  const root = filtersDir()
  if (!existsSync(root)) return []
  const out: string[] = []
  const scan = (dir: string, depth: number) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      let st
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        if (depth < 1 && !SKIP.has(name.toLowerCase())) scan(full, depth + 1)
      } else if (AUDIO[extname(name).toLowerCase()]) out.push(relative(root, full).split(sep).join('/'))
    }
  }
  scan(root, 0)
  return out.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

/** A sound file as a data: URL. The name is the one written in the filter (relative to its folder). */
export function readSound(name: string): string {
  const root = resolve(filtersDir())
  const full = resolve(root, name.replace(/\\/g, '/'))
  if (!full.startsWith(root + sep)) throw new Error('Only sound files in the filter folder can be played')
  const type = AUDIO[extname(full).toLowerCase()]
  if (!type) throw new Error('Not an mp3, wav or ogg file')
  if (!existsSync(full)) throw new Error(`${name} isn't in the filter folder`)
  if (statSync(full).size > 8 * 1024 * 1024) throw new Error('That sound file is too large to preview')
  return `data:${type};base64,${readFileSync(full).toString('base64')}`
}
