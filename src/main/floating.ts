// Small always-on-top windows that sit over the game: the price check popup, the build guide,
// the stash price overlay and trade whisper cards. None of them sends input to the game.
import { BrowserWindow, ipcMain, screen } from 'electron'
import { readJson, writeJson } from './store'
import { getSettings } from './settings'
import type { TradeWhisper } from '../shared/types'
import { giveBackFocus, keepAboveGame, takeFocus, takingFocus } from './gameFocus'
import { minimizeWindow } from './overGame'
import { copiedByPad } from './padCopy'
import { setPadMode } from './gamepad'

type Kit = { webPreferences: () => Electron.WebPreferences; loadView: (w: BrowserWindow, q: Record<string, string>) => void }
let kit: Kit

const BOUNDS = 'floating-bounds.json'
type Saved = Record<string, Electron.Rectangle>

function floatWin(name: string, opts: Electron.BrowserWindowConstructorOptions, view: string): BrowserWindow {
  const w = new BrowserWindow({
    frame: false,
    transparent: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    hasShadow: false,
    webPreferences: kit.webPreferences(),
    ...opts
  })
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setVisibleOnAllWorkspaces(true)
  w.on('show', () => keepAboveGame(w)) // Linux; the game may have started since
  kit.loadView(w, { view })
  w.on('closed', () => wins.delete(name))
  wins.set(name, w)
  return w
}
const wins = new Map<string, BrowserWindow>()
const alive = (name: string) => {
  const w = wins.get(name)
  return w && !w.isDestroyed() ? w : null
}

/** A window being dragged by its header follows the mouse until the button is let go. */
let dragging: { timer: NodeJS.Timeout; end: () => void } | null = null
function dragWindow(w: BrowserWindow | null, on: boolean): void {
  if (dragging) {
    clearInterval(dragging.timer)
    dragging.end()
    dragging = null
  }
  if (!on || !w || !w.isMovable()) return
  let at = screen.getCursorScreenPoint()
  let b = w.getBounds()
  let moved = false
  const step = () => {
    if (w.isDestroyed() || !w.isVisible()) return dragWindow(null, false)
    const p = screen.getCursorScreenPoint()
    if (!moved && Math.hypot(p.x - at.x, p.y - at.y) < 4) return // a click, or the start of a double one
    if (!moved && w.isMaximized()) {
      // pulled off the top of the screen: its old size, under the mouse
      const full = b
      w.unmaximize()
      const n = w.getNormalBounds()
      b = { ...n, x: Math.round(p.x - ((p.x - full.x) / full.width) * n.width), y: full.y }
      at = { x: p.x, y: at.y }
    }
    moved = true
    // the size goes along: moving alone makes a see-through window grow on scaled screens
    w.setBounds({ x: b.x + p.x - at.x, y: b.y + p.y - at.y, width: b.width, height: b.height })
  }
  // 'moved' tells the rest of the app, as when Windows does the dragging
  dragging = { timer: setInterval(step, 8), end: () => moved && !w.isDestroyed() && w.emit('moved') }
}

/** Windows the player moves and sizes keep their place between runs. */
function remember(name: string, w: BrowserWindow): void {
  const save = () => {
    if (w.isDestroyed() || w.isMinimized() || takingFocus(w)) return
    const s = readJson<Saved>(BOUNDS, {})
    s[name] = w.getBounds()
    writeJson(BOUNDS, s)
  }
  w.on('moved', save)
  w.on('resized', save)
}
function savedBounds(name: string, fallback: Electron.Rectangle): Electron.Rectangle {
  const b = readJson<Saved>(BOUNDS, {})[name]
  if (!b) return fallback
  // Ignore a saved place that is off every screen now.
  const on = screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width - 40 && b.x + b.width > d.bounds.x + 40 && b.y >= d.bounds.y - 10 && b.y < d.bounds.y + d.bounds.height - 40)
  return on ? b : fallback
}

// ---------------------------------------------------------------- price check popup
const POPUP_W = 400
let watch: NodeJS.Timeout | null = null

export function showPricePopup(): void {
  const w = alive('price') ?? floatWin('price', { width: POPUP_W, height: 220, resizable: false, focusable: true }, 'price')
  // Copied with the controller's left stick: the popup takes the controller (and focus) until B.
  const pad = copiedByPad()
  const at = screen.getCursorScreenPoint()
  const area = screen.getDisplayNearestPoint(at).workArea
  // Beside the cursor, on whichever side has room, so it doesn't cover the item. With the
  // controller the mouse is wherever it was left, so it goes left of centre, clear of the inventory.
  const x = pad ? area.x + Math.round(area.width / 2) - POPUP_W - 60 : at.x + 24 + POPUP_W > area.x + area.width ? at.x - 24 - POPUP_W : at.x + 24
  const y = pad ? area.y + Math.round(area.height * 0.18) : Math.min(Math.max(area.y, at.y - 120), area.y + area.height - 260)
  w.setBounds({ x, y, width: POPUP_W, height: w.getBounds().height })
  const go = () => {
    w.webContents.send('price:item')
    if (pad) {
      stopWatch() // no mouse to wander off; B closes it
      setPadMode(true)
      takeFocus(w)
      return
    }
    w.showInactive()
    followCursor(w, at)
  }
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go)
  else go()
}

/** Hide the popup once the mouse wanders off: after visiting it, or far from where it opened. */
function followCursor(w: BrowserWindow, start: Electron.Point): void {
  if (watch) clearInterval(watch)
  let entered = false
  const opened = Date.now()
  watch = setInterval(() => {
    if (w.isDestroyed() || !w.isVisible()) return stopWatch()
    const p = screen.getCursorScreenPoint()
    const b = w.getBounds()
    const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
    const margin = 60
    const near = p.x >= b.x - margin && p.x <= b.x + b.width + margin && p.y >= b.y - margin && p.y <= b.y + b.height + margin
    if (inside) entered = true
    const far = Math.hypot(p.x - start.x, p.y - start.y) > 320
    if ((entered && !near) || (!entered && far) || (!entered && Date.now() - opened > 25000)) {
      if (w.isFocused()) giveBackFocus()
      w.hide()
      stopWatch()
    }
  }, 150)
}
function stopWatch(): void {
  if (watch) clearInterval(watch)
  watch = null
}

// ---------------------------------------------------------------- Quick skills / Quick gear
const QUICK_W = 400
/** The instructions and Done button while copied items go into a build. The game keeps the keyboard. */
export function showQuick(): void {
  alive('price')?.hide()
  const area = screen.getPrimaryDisplay().workArea
  let w = alive('quick')
  if (!w) {
    // top centre: clear of the skills panel on the left and the inventory on the right
    const b = savedBounds('quick', { x: area.x + Math.round((area.width - QUICK_W) / 2), y: area.y + 40, width: QUICK_W, height: 330 })
    w = floatWin('quick', { x: b.x, y: b.y, width: QUICK_W, height: 330, resizable: false }, 'quick')
    remember('quick', w)
    const quick = w
    w.on('moved', () => !takingFocus(quick) && giveBackFocus()) // dragged into place: copying works again at once
  }
  const win = w
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => win.showInactive())
  else win.showInactive()
}
export function hideQuick(): void {
  alive('quick')?.hide()
}
/** B on the Quick window only gives the controller back to the game: closing it would drop the copies. */
export const staysOpen = (w: BrowserWindow): boolean => alive('quick') === w

// ---------------------------------------------------------------- build guide
export function openGuide(): void {
  const open = alive('guide')
  if (open) return void open.show()
  const area = screen.getPrimaryDisplay().workArea
  const b = savedBounds('guide', { x: area.x + 24, y: area.y + 120, width: 340, height: 560 })
  const w = floatWin('guide', { ...b, resizable: true, minWidth: 260, minHeight: 200 }, 'guide')
  remember('guide', w)
  w.once('ready-to-show', () => w.showInactive())
}

// ---------------------------------------------------------------- campaign HUD
/** Campaign bonuses drawn on the left like the game's quest tracker. Clicks always pass through. */
export function toggleCampaignHud(): boolean {
  const open = alive('hud')
  if (open?.isVisible()) {
    open.hide()
    return false
  }
  if (open) {
    open.showInactive()
    return true
  }
  const area = screen.getPrimaryDisplay().workArea
  const w = floatWin('hud', { x: area.x + 14, y: area.y + Math.round(area.height * 0.22), width: 430, height: 300, resizable: false, focusable: false }, 'hud')
  w.setIgnoreMouseEvents(true)
  w.once('ready-to-show', () => w.showInactive())
  return true
}
export const campaignHudOpen = (): boolean => Boolean(alive('hud')?.isVisible())

// ---------------------------------------------------------------- stash price overlay
export function openStash(): void {
  const open = alive('stash')
  if (open) return void open.show()
  const area = screen.getPrimaryDisplay().workArea
  // Roughly where the stash grid sits at 1080p; the player drags it onto the grid once.
  const b = savedBounds('stash', { x: area.x + 16, y: area.y + 160, width: 640, height: 690 })
  const w = floatWin('stash', { ...b, resizable: true, minWidth: 200, minHeight: 220 }, 'stash')
  remember('stash', w)
  w.once('ready-to-show', () => w.showInactive())
}

// ---------------------------------------------------------------- trade whisper cards
let pending: TradeWhisper[] = []

export function whisperCard(w: TradeWhisper): void {
  if (!getSettings().whisperAlerts) return
  pending = [w, ...pending].slice(0, 4)
  const win = alive('whisper') ?? makeWhisperWin()
  const go = () => {
    win.webContents.send('game:whisper', w)
    win.showInactive()
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', go)
  else go()
}
function makeWhisperWin(): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea
  const width = 460
  return floatWin('whisper', { x: area.x + Math.round((area.width - width) / 2), y: area.y + 8, width, height: 140, resizable: false }, 'whisper')
}
export const pendingWhispers = () => pending
export function dismissWhisper(id: string): void {
  pending = pending.filter((w) => w.id !== id)
  if (!pending.length) {
    giveBackFocus()
    alive('whisper')?.hide()
  }
}

/** B on a popup: close it like its own X does. False for windows that aren't popups (the editors). */
export function closeFloating(w: BrowserWindow): boolean {
  const name = [...wins].find(([, x]) => x === w)?.[0]
  if (!name) return false
  giveBackFocus()
  w.hide()
  return true
}

/** Linux has no "forward" for windows that let clicks through: the page is told where the mouse is
 *  instead, so its title bar can still take the mouse back. */
const forwarding = new Map<BrowserWindow, NodeJS.Timeout>()
function forwardMoves(w: BrowserWindow, on: boolean): void {
  clearInterval(forwarding.get(w))
  forwarding.delete(w)
  if (!on) return
  let last = ''
  const timer = setInterval(() => {
    if (w.isDestroyed()) return forwardMoves(w, false)
    if (!w.isVisible()) return
    const p = screen.getCursorScreenPoint()
    const b = w.getBounds()
    const [x, y] = [p.x - b.x, p.y - b.y]
    if (`${x},${y}` === last || x < 0 || y < 0 || x >= b.width || y >= b.height) return
    last = `${x},${y}`
    w.webContents.sendInputEvent({ type: 'mouseMove', x, y })
  }, 50)
  forwarding.set(w, timer)
}

// ---------------------------------------------------------------- shared calls from these windows
export function initFloating(k: Kit): void {
  kit = k
  const from = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)
  const wrap = (fn: (e: Electron.IpcMainInvokeEvent, ...a: any[]) => void) => async (e: Electron.IpcMainInvokeEvent, ...a: any[]) => {
    try {
      return { ok: true, data: fn(e, ...a) }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  }
  ipcMain.handle(
    'ui:fit',
    wrap((e, height: number) => {
      const w = from(e)
      if (!w) return
      const b = w.getBounds()
      const area = screen.getDisplayMatching(b).workArea
      const h = Math.max(60, Math.min(Math.round(height), area.height - 20))
      const y = Math.min(b.y, area.y + area.height - h)
      w.setBounds({ x: b.x, y, width: b.width, height: h })
    })
  )
  ipcMain.handle(
    'ui:size',
    wrap((e, width: number, height: number) => {
      const w = from(e)
      if (!w) return
      const [minW, minH] = w.getMinimumSize()
      const b = w.getBounds()
      w.setBounds({ x: b.x, y: b.y, width: Math.max(minW || 120, Math.round(width)), height: Math.max(minH || 80, Math.round(height)) })
      w.emit('resized')
    })
  )
  ipcMain.handle(
    'ui:close',
    wrap((e) => {
      giveBackFocus()
      from(e)?.hide()
    })
  )
  // Window buttons for the frameless editor windows (filter editor, passive tree).
  ipcMain.handle(
    'ui:window',
    wrap((e, action: 'minimize' | 'maximize' | 'close') => {
      const w = from(e)
      if (!w) return
      if (action === 'minimize') minimizeWindow(w)
      else if (action === 'maximize') w.isMaximized() ? w.unmaximize() : w.maximize()
      else if (action === 'close') w.close()
    })
  )
  ipcMain.handle('ui:drag', wrap((e, on: boolean) => dragWindow(from(e), Boolean(on))))
  // The mouse left a pinned window (guide, stash prices) after using it: the game gets the keys again.
  ipcMain.handle('ui:release', wrap(() => giveBackFocus()))
  ipcMain.handle(
    'ui:clickThrough',
    wrap((e, on: boolean) => {
      const w = from(e)
      if (!w) return
      w.setIgnoreMouseEvents(Boolean(on), { forward: true })
      if (process.platform === 'linux') forwardMoves(w, Boolean(on))
    })
  )
}

/** Preload the popup and whisper windows so they appear instantly the first time. */
export function prepareFloating(): void {
  if (!alive('price')) floatWin('price', { width: POPUP_W, height: 220, resizable: false }, 'price')
  if (!alive('whisper')) makeWhisperWin()
}
