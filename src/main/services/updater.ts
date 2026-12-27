// Updates from the project's GitHub Releases. Checking asks GitHub's API for the latest release.
// Installing uses electron-updater, which only the installed (NSIS) copy and the Linux AppImage can do; the portable .exe
// and a dev run get a link to the release page instead.
import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { GITHUB_OWNER, GITHUB_REPO, USER_AGENT } from '../../shared/brand'
import type { UpdateStatus } from '../../shared/types'

const kind = (): UpdateStatus['kind'] => (!app.isPackaged ? 'dev' : process.env['PORTABLE_EXECUTABLE_FILE'] || (process.platform === 'linux' && !process.env['APPIMAGE']) ? 'portable' : 'installed')
let status: UpdateStatus = { state: 'idle', current: app.getVersion(), kind: kind() }
let listener: (s: UpdateStatus) => void = () => {}
const set = (s: Partial<UpdateStatus>) => {
  status = { ...status, ...s }
  listener(status)
  return status
}

const newer = (a: string, b: string) => {
  const p = (v: string) => v.replace(/^v/, '').split(/[.-]/).map((x) => Number(x) || 0)
  const [x, y] = [p(a), p(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

export function onUpdateStatus(fn: (s: UpdateStatus) => void): void {
  listener = fn
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', () => set({ state: 'ready', percent: 100 }))
  autoUpdater.on('error', (e) => set({ state: 'error', error: e instanceof Error ? e.message : String(e) }))
}

export const updateStatus = (): UpdateStatus => status

export async function checkForUpdate(): Promise<UpdateStatus> {
  set({ state: 'checking', error: undefined })
  try {
    const r = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' }
    })
    if (r.status === 404) return set({ state: 'none', latest: undefined, error: undefined })
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
    const j = (await r.json()) as { tag_name: string; html_url: string; body?: string }
    const latest = j.tag_name.replace(/^v/, '')
    return set({ state: newer(latest, status.current) ? 'available' : 'none', latest, url: j.html_url, notes: j.body ?? '' })
  } catch (e) {
    return set({ state: 'error', error: e instanceof Error ? e.message : String(e) })
  }
}

/** Installed copy: download, then quit and run the new installer. Otherwise open the release page. */
export async function installUpdate(): Promise<UpdateStatus> {
  if (status.kind !== 'installed') {
    if (status.url) void shell.openExternal(status.url)
    return status
  }
  if (status.state === 'ready') {
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return status
  }
  set({ state: 'downloading', percent: 0 })
  try {
    await autoUpdater.checkForUpdates()
    await autoUpdater.downloadUpdate()
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return set({ state: 'ready', percent: 100 })
  } catch (e) {
    return set({ state: 'error', error: e instanceof Error ? e.message : String(e) })
  }
}
