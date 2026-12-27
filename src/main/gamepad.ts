// Xbox controller support. Reads the controller through XInput (koffi) on Windows and SDL on Linux (linux/sdlPad.ts), using the
// extended read that also reports the Guide (home) button, and drives the companion's windows:
// (the buttons named here are the defaults; Settings → Keybinds changes them, see shared/binds.ts)
//   Guide        open / close the companion (focus it if it's open behind something)
//   View         move between the companion's open windows (panel, popups, guide, editors)
//   left stick click  with the passive tree open beside the panel: swap between the two
//   everything else goes to the window that has focus; the page itself (renderer/pad.ts) turns it
//   into moving the highlight, clicking, scrolling and tab changes.
// It only reads the controller. Nothing is sent to the game; the clicks and scrolls it makes are
// delivered to our own windows only (webContents.sendInputEvent).
import { BrowserWindow, ipcMain } from 'electron'
import { getSettings } from './settings'
import { copyHoveredItem } from './padCopy'
import { quickState } from './services/quickCopy'
import { giveBackFocus, takeFocus } from './gameFocus'
import { staysOpen } from './floating'
import { sdlReader } from './linux/sdlPad'
import { closeKeys, openKeys } from './linux/keys'
import { isDown, PAD_LIST, padBindsOf, toPage, type PadAction, type PadControl } from '../shared/binds'

export interface PadState {
  c: boolean // a controller is connected
  b: number // XInput button bits
  lt: number // triggers 0..255
  rt: number
  lx: number // sticks -100..100 after the dead zone, +y = up
  ly: number
  rx: number
  ry: number
}
const NEUTRAL: PadState = { c: false, b: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 }

type Read = (slot: number, out: Record<string, number>) => number
let read: Read | null = null
let tried = false // SDL not usable: don't ask again 60 times a second

function load(): Read | null {
  // Dev self-test: POE_COMPANION_FAKEPAD=<file.json> reads raw XInput values from a file instead.
  const fake = process.env['POE_COMPANION_FAKEPAD']
  if (fake && !read)
    read = (_slot, out) => {
      try {
        Object.assign(out, { b: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 }, JSON.parse(require('node:fs').readFileSync(fake, 'utf8')))
        return 0
      } catch {
        return 1167
      }
    }
  if (!read && !tried && process.platform === 'linux') {
    tried = true
    try {
      read = sdlReader()
    } catch (e) {
      console.warn('controller support unavailable', e)
    }
  }
  if (read || process.platform !== 'win32') return read
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    koffi.struct('XINPUT_STATE_EX', { p: 'uint32', b: 'uint16', lt: 'uint8', rt: 'uint8', lx: 'int16', ly: 'int16', rx: 'int16', ry: 'int16' })
    const lib = 'xinput1_4.dll'
    koffi.load(lib)
    const k32 = koffi.load('kernel32.dll')
    const getProc = k32.func('void* __stdcall GetProcAddress(void* h, uintptr_t name)')
    const getModule = k32.func('void* __stdcall GetModuleHandleW(str16 name)')
    // XInputGetStateEx has no name, only ordinal 100: XInputGetState plus the Guide button.
    let fn = getProc(getModule(lib), 100)
    let proto = koffi.proto('uint32 __stdcall XInputGetStateEx(uint32 slot, _Out_ XINPUT_STATE_EX* s)')
    if (!fn) {
      fn = getProc(getModule(lib), 2) // XInputGetState: everything but Guide
      proto = koffi.proto('uint32 __stdcall XInputGetState(uint32 slot, _Out_ XINPUT_STATE_EX* s)')
    }
    if (!fn) return null
    read = (slot, out) => koffi.call(fn, proto, slot, out)
  } catch (e) {
    console.warn('controller support unavailable', e)
  }
  return read
}

/** -32768..32767 → -100..100 with the standard XInput dead zone. */
const axis = (v: number, dead = 7849): number => {
  const a = Math.abs(v)
  return a < dead ? 0 : Math.sign(v) * Math.min(100, Math.round(((a - dead) * 100) / (32767 - dead)))
}

type Kit = { main: () => BrowserWindow | null; showMain: () => void; toggleMain: () => void; hideMain: () => void; closeFloating: (w: BrowserWindow) => boolean; partner: (w: BrowserWindow) => BrowserWindow | null }

let kitRef: Kit | null = null
let timer: NodeJS.Timeout | null = null
let slot = -1
let nextScan = 0
let state: PadState = NEUTRAL
let picked: BrowserWindow | null = null // a window chosen with View that can't take focus (the HUD)
let sentTo: BrowserWindow | null = null
let lastStatus = ''
/** Controller mode: the panel was opened with Guide (or the controller was used since). Opening it
 *  with the hotkey or tray puts it back in mouse mode: no LB / RB badges, no highlight. */
let padMode = false
export function setPadMode(on: boolean): void {
  padMode = on
  status()
}
export const isPadMode = (): boolean => padMode
let pickedAt = 0
// B closes a window as soon as it is pressed, but focus only goes back to the game once every
// button is let go: the game reads the controller as soon as it has focus, and would otherwise
// take that same B press as its own (closing the inventory under the price popup).
let onRelease: (() => void) | null = null
let releasedSince = 0
let releaseBy = 0
function whenReleased(fn: () => void): void {
  onRelease = fn
  releasedSince = 0
  releaseBy = Date.now() + 4000 // never wait on a stuck button for ever
}

/** Quick set (Settings → Keybinds) is waiting for a button: its window hears which one once every button
 *  is let go, and nothing else reacts meanwhile. Buttons already held when it starts don't count. */
let capture: { wc: Electron.WebContents; ready: boolean; got: PadControl | null } | null = null
function captureStep(prev: PadState, next: PadState): void {
  if (!capture) return
  if (capture.wc.isDestroyed()) return void (capture = null)
  const down = PAD_LIST.filter((c) => isDown(next, c))
  if (!capture.ready) capture.ready = !down.length
  else {
    capture.got = down.find((c) => !isDown(prev, c)) ?? capture.got
    if (!down.length && capture.got) {
      const { wc, got } = capture
      capture = null
      wc.send('pad:captured', got)
    }
  }
}

/** Leave our windows once the controller's buttons are up, so the game doesn't take the same press. */
export function afterRelease(fn: () => void): void {
  if (state.b) whenReleased(fn)
  else fn()
}

const ours = (w: BrowserWindow | null | undefined): w is BrowserWindow => Boolean(w && !w.isDestroyed() && w.isVisible())

/** The window the controller drives: the one of ours with focus, else a View-picked HUD. */
function target(): BrowserWindow | null {
  const f = BrowserWindow.getFocusedWindow()
  if (ours(f)) return f
  return ours(picked) ? picked : null
}

/** Visible companion windows in a stable order: the panel first, then the rest as created. */
function cycleList(kit: Kit): BrowserWindow[] {
  const main = kit.main()
  const rest = BrowserWindow.getAllWindows()
    .filter((w) => w !== main && ours(w))
    .sort((a, b) => a.id - b.id)
  return [...(ours(main) ? [main] : []), ...rest]
}

function nextWindow(kit: Kit): void {
  const list = cycleList(kit)
  if (!list.length) return
  const now = target()
  const w = list[(list.indexOf(now as BrowserWindow) + 1) % list.length]
  picked = null
  if (w.isFocusable()) {
    takeFocus(w)
  } else {
    picked = w // the HUD lets clicks through and never takes focus
    pickedAt = Date.now()
  }
}

/** Every window learns whether a controller is connected and whether it is the one being driven. */
function status(): void {
  const t = target()
  const swap = Boolean(t && kitRef?.partner(t))
  const sig = `${state.c}|${padMode}|${t?.id ?? 0}|${swap}|${BrowserWindow.getAllWindows().length}`
  if (sig === lastStatus) return
  lastStatus = sig
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('pad:status', { connected: state.c, active: w === t, mode: padMode, swap })
}

function poll(kit: Kit): void {
  const r = load()
  if (!r) return
  const now = Date.now()
  let next: PadState = NEUTRAL
  if (slot < 0 && now >= nextScan) {
    // Empty slots are slow to ask (~0.5 ms), so look for a controller only every 2 s.
    nextScan = now + 2000
    for (let i = 0; i < 4; i++)
      if (r(i, {}) === 0) {
        slot = i
        break
      }
  }
  if (slot >= 0) {
    const s: Record<string, number> = {}
    if (r(slot, s) === 0) next = { c: true, b: s.b, lt: s.lt, rt: s.rt, lx: axis(s.lx), ly: axis(s.ly), rx: axis(s.rx), ry: axis(s.ry) }
    else slot = -1
  }
  const prev = state
  state = next
  if (next.c && !prev.c && getSettings().gamepadPriceCheck !== false) openKeys() // Linux: ready for the first copy
  if (picked && JSON.stringify(prev) !== JSON.stringify(next)) pickedAt = now
  if (picked && now - pickedAt > 15000) picked = null // back to playing: the HUD lets go
  if (onRelease) {
    if (next.b === 0) releasedSince ||= now
    else releasedSince = 0
    if ((releasedSince && now - releasedSince >= 60) || now > releaseBy) {
      const fn = onRelease
      onRelease = null
      fn()
    }
  }
  if (capture) return captureStep(prev, next)
  const binds = padBindsOf(getSettings())
  const hit = (a: PadAction): boolean => isDown(next, binds[a]) && !isDown(prev, binds[a])
  if (getSettings().gamepad !== false) {
    if (hit('open') && getSettings().gamepadGuide !== false) kit.toggleMain()
    // In game (no companion window in front): the copy button price-checks the selected item.
    const s = getSettings()
    if (hit('copy') && !target() && (quickState() || (s.gamepadPriceCheck !== false && (s.priceCheck || s.wealthCapture)))) void copyHoveredItem()
    // The passive tree open beside the panel: the swap button goes between the two.
    const here = target()
    const other = hit('swap') && here ? kit.partner(here) : null
    if (other) {
      padMode = true
      picked = null
      takeFocus(other)
    }
    if (hit('windows')) {
      padMode = true
      nextWindow(kit)
    }
    // Picking up the controller in a companion window switches to controller mode too.
    const pushed = Math.max(Math.abs(next.lx), Math.abs(next.ly), Math.abs(next.rx), Math.abs(next.ry)) > 50
    const anyOther = PAD_LIST.some((c) => c !== binds.open && isDown(next, c) && !isDown(prev, c))
    if (!padMode && target() && (anyOther || pushed)) padMode = true
  }
  status()
  const t = getSettings().gamepad === false ? null : target()
  // A window that stops being driven gets a neutral state, so nothing stays held down in it.
  if (sentTo && sentTo !== t && !sentTo.isDestroyed()) sentTo.webContents.send('pad:state', { ...NEUTRAL, c: next.c })
  const swaps = Boolean(t && kit.partner(t)) // then that click is ours, not the page's
  if (t && (t !== sentTo || JSON.stringify(prev) !== JSON.stringify(next))) t.webContents.send('pad:state', toPage(next, binds, swaps))
  sentTo = t
}

export function startGamepad(kit: Kit): void {
  if (timer) return
  kitRef = kit
  if (load()) timer = setInterval(() => poll(kit), 16)

  // The page asks for real input in its own window: hover, clicks, drags, wheel and keys.
  type In =
    | { type: 'move' | 'down' | 'up'; x: number; y: number; button?: 'left' | 'right'; held?: boolean }
    | { type: 'wheel'; x: number; y: number; dx: number; dy: number }
    | { type: 'key'; key: string }
  ipcMain.handle('pad:input', (e, i: In) => {
    const wc = e.sender
    if (i.type === 'key') {
      wc.sendInputEvent({ type: 'keyDown', keyCode: i.key })
      wc.sendInputEvent({ type: 'keyUp', keyCode: i.key })
    } else if (i.type === 'wheel') {
      wc.sendInputEvent({ type: 'mouseWheel', x: Math.round(i.x), y: Math.round(i.y), deltaX: i.dx, deltaY: i.dy, canScroll: true } as Electron.MouseWheelInputEvent)
    } else {
      const ev = { x: Math.round(i.x), y: Math.round(i.y), button: i.button ?? 'left', clickCount: 1 }
      const modifiers = i.held ? (['leftbuttondown'] as Electron.InputEvent['modifiers']) : undefined
      wc.sendInputEvent({ type: i.type === 'move' ? 'mouseMove' : i.type === 'down' ? 'mouseDown' : 'mouseUp', ...ev, ...(modifiers ? { modifiers } : {}) })
    }
    return { ok: true }
  })
  // B with nothing left to back out of: close the panel or the popup (editors stay open).
  ipcMain.handle('pad:back', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (!w) return { ok: true }
    if (w === picked) {
      picked = null
      return { ok: true }
    }
    if (onRelease) return { ok: true } // already closing
    if (staysOpen(w)) {
      whenReleased(() => void giveBackFocus())
      return { ok: true }
    }
    // Gone from view now; focus stays with us (so B doesn't reach the game) until B is let go.
    w.setOpacity(0)
    whenReleased(() => {
      if (w.isDestroyed()) return
      if (w === kit.main()) kit.hideMain()
      else kit.closeFloating(w)
      w.setOpacity(1)
    })
    return { ok: true }
  })
  // The editors' Start menu: close this window and give the controller back to the panel.
  ipcMain.handle('pad:closeWindow', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (w && w !== kit.main()) w.close()
    padMode = true
    kit.showMain()
    return { ok: true }
  })
  ipcMain.handle('pad:capture', (e, on: boolean) => {
    capture = on ? { wc: e.sender, ready: false, got: null } : null
    return { ok: true }
  })
  // A window that just loaded asks where things stand (it may have missed the last announcement).
  ipcMain.handle('pad:status', (e) => ({ ok: true, data: { connected: state.c, active: BrowserWindow.fromWebContents(e.sender) === target(), mode: padMode, swap: Boolean(target() && kit.partner(target()!)) } }))
}

export function stopGamepad(): void {
  if (timer) clearInterval(timer)
  timer = null
  closeKeys()
}
