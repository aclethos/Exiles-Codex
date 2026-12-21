import { copyFileSync, existsSync, mkdirSync, watch, type FSWatcher } from 'node:fs'
import { basename, join } from 'node:path'
import { dataPath } from '../store'

/** Reject anything that isn't a bare filename with the expected extension. */
export function safeName(file: string, ext: string): string {
  const name = basename(file)
  if (name !== file || !name.toLowerCase().endsWith(ext) || name.startsWith('.')) {
    throw new Error(`Invalid file name: ${file}`)
  }
  return name
}

/** Copy a file into userData/backups/<kind>/ before it is overwritten or removed. */
export function backup(kind: string, fullPath: string): string | null {
  if (!existsSync(fullPath)) return null
  const dir = dataPath('backups', kind)
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dest = join(dir, `${basename(fullPath)}.${stamp}.bak`)
  copyFileSync(fullPath, dest)
  return dest
}

/** Debounced directory watcher. Returns a disposer. */
export function watchDir(dir: string, filter: (f: string) => boolean, onChange: () => void): () => void {
  let timer: NodeJS.Timeout | null = null
  let w: FSWatcher | null = null
  try {
    w = watch(dir, (_evt, f) => {
      if (f && !filter(f.toString())) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(onChange, 250)
    })
  } catch {
    // directory missing; nothing to watch yet
  }
  return () => {
    if (timer) clearTimeout(timer)
    w?.close()
  }
}
