// The skill browser: the game's Gemcutting window, with every skill in it. One window, opened from
// the Builds tab; its videos play through a worker process that lives as long as the window.
import { app, BrowserWindow, MessageChannelMain, screen, utilityProcess, type UtilityProcess } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { dataPath } from '../store'
import { keepOverGame, overGameOptions } from '../overGame'
import { findGame } from '../services/gameLog'

/** The window's art is drawn at this shape (see SkillBrowser.tsx) and scaled to fit. */
const [W, H] = [2240, 1460]
let win: BrowserWindow | null = null
let worker: UtilityProcess | null = null

function stopVideo(): void {
  worker?.kill()
  worker = null
}

/** Gives the window a line to a fresh video worker. */
export function connectVideo(w: BrowserWindow | null): void {
  if (!w || w !== win) return
  stopVideo()
  const game = findGame()
  if (!game || !existsSync(join(game, 'Art', 'Videos', 'SkillTutorials')))
    throw new Error("The game's skill videos were not found on this PC. If Path of Exile 2 is installed, set the path to its Client.txt in Settings.")
  const p = utilityProcess.fork(join(__dirname, 'skillVideo.js'), [game, ...(process.platform === 'linux' ? [join(app.getAppPath(), 'vendor'), dataPath('wine')] : [])], { serviceName: 'Skill videos', stdio: 'ignore' })
  worker = p
  const { port1, port2 } = new MessageChannelMain()
  p.postMessage(null, [port1])
  w.webContents.postMessage('skills:video', null, [port2])
  p.on('exit', () => {
    if (worker !== p) return
    worker = null
    if (!w.isDestroyed()) w.webContents.send('skills:videoEnded')
  })
}

export function openSkills(webPreferences: Electron.WebPreferences, load: (w: BrowserWindow, q: Record<string, string>) => void, closed: () => void): void {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    return win.focus()
  }
  const { workArea: a } = screen.getPrimaryDisplay()
  const k = Math.min((a.width - 20) / W, (a.height - 10) / H, 1)
  const [width, height] = [Math.round(W * k), Math.round(H * k)]
  const w = new BrowserWindow({
    x: a.x + Math.round((a.width - width) / 2),
    y: a.y + Math.round((a.height - height) / 2),
    width,
    height,
    minWidth: 900,
    minHeight: 587,
    title: 'Skill Gems',
    transparent: true, // only the game's frame shows
    hasShadow: false,
    frame: false,
    autoHideMenuBar: true,
    ...overGameOptions(),
    webPreferences
  })
  win = w
  keepOverGame(w)
  w.on('closed', () => {
    win = null
    stopVideo()
    closed()
  })
  load(w, { view: 'skills' })
}
export const stopSkills = stopVideo
