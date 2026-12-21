// Controller price check: the game copies the hovered item's text on Ctrl+C, but a controller
// has no Ctrl+C. When the player clicks the left stick while Path of Exile 2 is the window in front,
// this presses Ctrl+C once for them, the same single keystroke they would make on the keyboard;
// the clipboard watcher (ipc.ts) then prices the item. It never sends anything else, never
// repeats, and does nothing while any other window is in front.
import { clipboard } from 'electron'

type Fn = (...a: unknown[]) => unknown
let u: { fg: Fn; title: Fn; key: Fn } | null = null

function load(): typeof u {
  if (u || process.platform !== 'win32') return u
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const lib = koffi.load('user32.dll')
    u = {
      fg: lib.func('void* __stdcall GetForegroundWindow()'),
      title: lib.func('int __stdcall GetWindowTextW(void* hwnd, _Out_ uint16_t* text, int max)'),
      key: lib.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)')
    }
  } catch (e) {
    console.warn('controller copy unavailable', e)
  }
  return u
}

/** Is the game the window in front? (by its window title) */
export function gameInFront(): boolean {
  const a = load()
  if (!a) return false
  const h = a.fg()
  if (!h) return false
  const buf = new Uint16Array(256)
  const n = a.title(h, buf, 256) as number
  return /^Path of Exile/i.test(String.fromCharCode(...buf.subarray(0, n)))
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
  const a = load()
  if (!a || !gameInFront()) return false
  // Empty the clipboard first so copying the same item twice still shows the popup; if the game
  // copies nothing (no item selected), put back what was there.
  // (readText is typed as async in this Electron; await covers both)
  const before = await Promise.resolve(clipboard.readText())
  askedAt = Date.now()
  clipboard.clear()
  a.key(VK_CONTROL, 0x1d, 0, 0)
  a.key(VK_C, 0x2e, 0, 0)
  a.key(VK_C, 0x2e, KEYUP, 0)
  a.key(VK_CONTROL, 0x1d, KEYUP, 0)
  setTimeout(async () => {
    if (!(await Promise.resolve(clipboard.readText())) && before) clipboard.writeText(before)
  }, 700)
  return true
}
