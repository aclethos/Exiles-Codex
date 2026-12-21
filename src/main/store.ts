// Tiny JSON persistence in Electron's userData folder.
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'

export function dataPath(...parts: string[]): string {
  return join(app.getPath('userData'), ...parts)
}

export function readJson<T>(name: string, fallback: T): T {
  const p = dataPath(name)
  if (!existsSync(p)) return fallback
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as T
  } catch {
    return fallback
  }
}

export function writeJson(name: string, value: unknown): void {
  const p = dataPath(name)
  mkdirSync(dirname(p), { recursive: true })
  const tmp = p + '.tmp'
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  renameSync(tmp, p) // atomic-ish replace
}
