// While the companion runs, Windows' Game Bar shouldn't also open on the controller's Guide button
// (the companion uses it). This turns off Game Bar's own "Open Game Bar using this button on a
// controller" switch (HKCU\Software\Microsoft\GameBar, UseNexusForGameBarEnabled) and puts it back
// when the companion quits. The original value is kept on disk first, so a crash or a forced stop
// is undone on the next start. Nothing else about Game Bar changes (Win+G still opens it).
import { execFileSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { dataPath, readJson, writeJson } from './store'

const KEY = 'HKCU\\Software\\Microsoft\\GameBar'
const VALUE = 'UseNexusForGameBarEnabled'
const FILE = 'gamebar-restore.json'
type Saved = { value: number | null } // null: the value wasn't set (Windows' default, on)

const reg = (args: string[]): string => execFileSync('reg.exe', args, { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

function read(): number | null {
  try {
    const m = /REG_DWORD\s+0x([0-9a-f]+)/i.exec(reg(['query', KEY, '/v', VALUE]))
    return m ? parseInt(m[1], 16) : null
  } catch {
    return null // not set
  }
}

function write(v: number | null): void {
  try {
    if (v === null) reg(['delete', KEY, '/v', VALUE, '/f'])
    else reg(['add', KEY, '/v', VALUE, '/t', 'REG_DWORD', '/d', String(v), '/f'])
  } catch (e) {
    console.warn('Game Bar setting', e)
  }
}

// Dev self-tests run against throwaway data and must not touch the real Windows setting.
const enabled = (): boolean => process.platform === 'win32' && (!process.env['POE_COMPANION_USERDATA'] || process.env['POE_COMPANION_GAMEBAR'] === '1')

/** Turn Game Bar's controller button off, remembering how it was (unless already remembered). */
export function holdGameBar(): void {
  if (!enabled()) return
  if (!existsSync(dataPath(FILE))) writeJson(FILE, { value: read() } satisfies Saved)
  if (read() !== 0) write(0)
}

/** Put Game Bar's controller button back the way it was, if we changed it. */
export function releaseGameBar(): void {
  if (!enabled() || !existsSync(dataPath(FILE))) return
  const saved = readJson<Saved>(FILE, { value: null })
  write(saved.value)
  rmSync(dataPath(FILE), { force: true })
}

/** Follow the settings: hold it while the Guide button belongs to the companion. */
export function syncGameBar(want: boolean): void {
  if (want) holdGameBar()
  else releaseGameBar()
}
