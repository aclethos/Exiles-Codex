// Gives keyboard focus back to the game when an overlay window closes. Electron can't focus
// another program's window, so this calls user32 through koffi (Windows only).
// It only changes which window is in front; it sends no input to the game.
import { BrowserWindow } from 'electron'

type Fn = (...a: unknown[]) => unknown
let api: { fg: Fn; pidOf: Fn; set: Fn; isWin: Fn; iconic: Fn; find: Fn; place: Fn } | null = null
let lastOther: unknown = null // the last window outside this app that had focus (normally the game)
let timer: NodeJS.Timeout | null = null

function load(): typeof api {
  if (api || process.platform !== 'win32') return api
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const u = koffi.load('user32.dll')
    api = {
      fg: u.func('void* __stdcall GetForegroundWindow()'),
      pidOf: u.func('uint32 __stdcall GetWindowThreadProcessId(void* hwnd, _Out_ uint32* pid)'),
      set: u.func('bool __stdcall SetForegroundWindow(void* hwnd)'),
      isWin: u.func('bool __stdcall IsWindow(void* hwnd)'),
      iconic: u.func('bool __stdcall IsIconic(void* hwnd)'),
      find: u.func('void* __stdcall FindWindowW(str16 cls, str16 title)'),
      place: u.func('bool __stdcall SetWindowPos(intptr hwnd, void* after, int x, int y, int cx, int cy, uint32 flags)')
    }
  } catch (e) {
    console.warn('focus helper unavailable', e)
  }
  return api
}

/** Watch which window is in front, remembering the last one that isn't ours. */
export function startFocusWatch(): void {
  const a = load()
  if (!a || timer) return
  const tick = () => {
    const h = a.fg()
    if (!h) return
    const pid = [0]
    a.pidOf(h, pid)
    if (pid[0] && pid[0] !== process.pid) lastOther = h
  }
  tick()
  timer = setInterval(tick, 300)
}

export function stopFocusWatch(): void {
  if (timer) clearInterval(timer)
  timer = null
}

/** If one of our windows has focus, hand it back to the window that had it before (the game). */
export function giveBackFocus(): boolean {
  const a = load()
  if (!a || !lastOther) return false
  if (!BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isFocused())) return false
  if (!a.isWin(lastOther) || a.iconic(lastOther)) return false
  return Boolean(a.set(lastOther))
}

/** Is one of this app's windows really in front, by Windows' own account? */
export function weAreInFront(): boolean {
  const a = load()
  const h = a?.fg()
  if (!a || !h) return !a // can't tell without the helper: don't fight over it
  const pid = [0]
  a.pidOf(h, pid)
  return pid[0] === process.pid
}

/** The game's window. POE_COMPANION_GAMEWIN names a stand-in for tests. */
const gameWindow = (): unknown => {
  const test = process.env['POE_COMPANION_GAMEWIN']
  return load()?.find(test ? null : 'POEWindowClass', test ?? 'Path of Exile 2') ?? null
}

/** Is the game running, minimized or not? */
export const gameRunning = (): boolean => Boolean(gameWindow())

/** Is the game running and not minimized? */
export function gameOnScreen(): boolean {
  const g = gameWindow()
  return Boolean(g && !api!.iconic(g))
}

/** Whose window is in front. */
export function frontWindow(): 'ours' | 'game' | 'other' | 'none' {
  const h = load()?.fg()
  if (!h) return 'none'
  if (weAreInFront()) return 'ours'
  const [front, game] = [[0], [0]]
  api!.pidOf(h, front)
  const g = gameWindow()
  if (g) api!.pidOf(g, game)
  return front[0] === game[0] ? 'game' : 'other'
}

/** Slips one of our windows right behind the one in front. */
export function putBehindFront(w: BrowserWindow): void {
  const h = load()?.fg()
  if (h) api!.place(w.getNativeWindowHandle().readBigInt64LE(), h, 0, 0, 0, 0, 0x13) // keep size, place and focus
}

/** Windows being put in front right now: their minimize / move / blur events aren't the player's. */
const taking = new WeakSet<BrowserWindow>()
export const takingFocus = (w: BrowserWindow): boolean => taking.has(w)

/**
 * Show a window and really give it focus. Windows doesn't count a controller press as input, so it
 * may refuse to let us in front of the game: our window is drawn on top while the game keeps the
 * controller. Minimizing and restoring our own window is allowed. Nothing is sent to the game.
 */
export function takeFocus(w: BrowserWindow): void {
  w.show()
  w.focus()
  const again = (left: number): void => {
    if (w.isDestroyed() || !w.isVisible() || weAreInFront()) return
    const opacity = w.getOpacity()
    taking.add(w)
    w.setOpacity(0) // no flicker
    w.minimize()
    w.restore()
    w.focus()
    w.setOpacity(opacity)
    setTimeout(() => {
      taking.delete(w)
      if (left > 1) again(left - 1)
    }, 150)
  }
  setTimeout(() => !taking.has(w) && again(2), 40)
}
