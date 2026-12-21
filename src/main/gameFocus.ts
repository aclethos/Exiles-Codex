// Gives keyboard focus back to the game when an overlay window closes. Electron can't focus
// another program's window, so this calls user32 through koffi (Windows only).
// It only changes which window is in front; it sends no input to the game.
import { BrowserWindow } from 'electron'

type Fn = (...a: unknown[]) => unknown
let api: { fg: Fn; pidOf: Fn; set: Fn; isWin: Fn; iconic: Fn } | null = null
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
      iconic: u.func('bool __stdcall IsIconic(void* hwnd)')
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
