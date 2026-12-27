// Controller price check: the game copies the hovered item's text on Ctrl+C, but a controller
// has no Ctrl+C. When the player clicks the left stick while Path of Exile 2 is the window in front,
// this presses Ctrl+C once for them, the same single keystroke they would make on the keyboard;
// the clipboard watcher (ipc.ts) then prices the item. It never sends anything else, never
// repeats, and does nothing while any other window is in front.
// GGG's overlay rules allow reading the clipboard once per manual key press, so the watcher only
// polls Windows' clipboard change counter (clipboardSeq, which reads no contents) and reads the text
// once when it changed while the game was in front, i.e. once per Ctrl+C.

import { clipboard } from 'electron'
import { existsSync, readFileSync, statSync } from 'node:fs'
import * as x11 from './linux/x11'

const LINUX = process.platform === 'linux'
type Fn = (...a: unknown[]) => unknown
let u: { fg: Fn; title: Fn; key: Fn; seq: Fn } | null = null

function load(): typeof u {
  if (u || process.platform !== 'win32') return u
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const lib = koffi.load('user32.dll')
    u = {
      fg: lib.func('void* __stdcall GetForegroundWindow()'),
      title: lib.func('int __stdcall GetWindowTextW(void* hwnd, _Out_ uint16_t* text, int max)'),
      key: lib.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)'),
      seq: lib.func('uint32_t __stdcall GetClipboardSequenceNumber()')
    }
  } catch (e) {
    console.warn('controller copy unavailable', e)
  }
  return u
}

// Dev self-test: POE_COMPANION_FAKECLIP=<file.txt> stands in for the clipboard, with the game in front.
const FAKE = process.env['POE_COMPANION_FAKECLIP']
/** The text just copied in game. */
export async function copiedText(): Promise<string> {
  return FAKE ? readFileSync(FAKE, 'utf8') : await Promise.resolve(clipboard.readText())
}

/** Is the game the window in front? (by its window title) */
export function gameInFront(): boolean {
  if (FAKE) return true
  if (LINUX) return x11.isGame(x11.activeWindow())
  const a = load()
  if (!a) return false
  const h = a.fg()
  if (!h) return false
  const buf = new Uint16Array(256)
  const n = a.title(h, buf, 256) as number
  return /^Path of Exile/i.test(String.fromCharCode(...buf.subarray(0, n)))
}

/** The system's clipboard change counter: changes on every copy, without reading the clipboard. -1 if unavailable. */
export function clipboardSeq(): number {
  if (FAKE) return existsSync(FAKE) ? Math.round(statSync(FAKE).mtimeMs) : 0
  if (LINUX) return x11.copyCount()
  const a = load()
  return a ? (a.seq() as number) : -1
}

/** When the controller last asked for a copy: the popup that follows should take the controller. */
let askedAt = 0
export function copiedByPad(): boolean {
  const yes = Date.now() - askedAt < 2500
  askedAt = 0
  return yes
}

const VK_CONTROL = 0x11
const VK_C = 0x43
const KEYUP = 0x0002

/** Ctrl+C in the game for the item under the controller's selection. Returns false if the game isn't in front. */
export async function copyHoveredItem(): Promise<boolean> {
  // Dev self-test with the fake controller: note the request only (no keystroke, no clipboard).
  if (process.env['POE_COMPANION_FAKEPAD']) {
    askedAt = Date.now()
    return true
  }
  if (LINUX) {
    if (!gameInFront()) return false
    askedAt = Date.now()
    return x11.pressCopy()
  }
  const a = load()
  if (!a || !gameInFront()) return false
  // Copying the same item twice still changes the clipboard counter, so nothing is read or cleared here.
  askedAt = Date.now()
  a.key(VK_CONTROL, 0x1d, 0, 0)
  a.key(VK_C, 0x2e, 0, 0)
  a.key(VK_C, 0x2e, KEYUP, 0)
  a.key(VK_CONTROL, 0x1d, KEYUP, 0)
  return true
}
