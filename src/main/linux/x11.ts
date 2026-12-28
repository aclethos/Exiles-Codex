// The Linux side of gameFocus.ts and padCopy.ts: which window is in front, handing focus over, and
// noticing a copy. The app and the game (through Proton) are both X11 programs, on a Wayland desktop
// too (XWayland), so this asks the X server through libxcb. xcb hands errors back (a window that has
// just closed) where Xlib would end the program.
import type { BrowserWindow } from 'electron'
import { pressWith } from './keys'

type Fn = (...a: any[]) => any
interface X {
  c: unknown
  root: number
  f: Record<'prop' | 'propReply' | 'value' | 'valueLen' | 'send' | 'flush' | 'poll' | 'fake' | 'free' | 'change' | 'broken' | 'keysyms' | 'keysymsReply' | 'keysymsList' | 'keysymsLen', Fn>
  atom: (name: string) => number
  koffi: any
  copyEvent: number // the event number XFixes uses for "the clipboard has a new owner"
  idMask: number // the part of a window's id that differs within one program
  minKey: number
  maxKey: number
}

let x: X | null = null
let failed = false
let copies = 0

function load(): X | null {
  if (x || failed || process.platform !== 'linux') return x
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const lib = koffi.load('libxcb.so.1')
    const fixes = koffi.load('libxcb-xfixes.so.0')
    const test = koffi.load('libxcb-xtest.so.0')
    koffi.struct('xcb_cookie', { sequence: 'uint32_t' })
    koffi.struct('xcb_screens', { data: 'void*', rem: 'int', index: 'int' })
    const c = lib.func('void* xcb_connect(const char* name, void* screen)')(null, null)
    if (lib.func('int xcb_connection_has_error(void* c)')(c)) throw new Error('no X server (is XWayland off?)')
    // the program's own free: Electron replaces the C library's memory functions with its own
    const free = koffi.load(null).func('void free(void* p)')
    const setup = lib.func('void* xcb_get_setup(void* c)')(c)
    const screen = lib.func('xcb_screens xcb_setup_roots_iterator(void* setup)')(setup).data
    const root = koffi.decode(screen, 'uint32_t') as number
    const intern = lib.func('xcb_cookie xcb_intern_atom(void* c, uint8_t only, uint16_t len, const char* name)')
    const internReply = lib.func('void* xcb_intern_atom_reply(void* c, xcb_cookie k, void* err)')
    const atoms = new Map<string, number>()
    const atom = (name: string): number => {
      let a = atoms.get(name)
      if (a === undefined) {
        const r = internReply(c, intern(c, 0, name.length, name), null)
        a = r ? (koffi.decode(r, 8, 'uint32_t') as number) : 0
        if (r) free(r)
        atoms.set(name, a)
      }
      return a
    }
    const f = {
      prop: lib.func('xcb_cookie xcb_get_property(void* c, uint8_t del, uint32_t win, uint32_t prop, uint32_t type, uint32_t off, uint32_t len)'),
      propReply: lib.func('void* xcb_get_property_reply(void* c, xcb_cookie k, void* err)'),
      value: lib.func('void* xcb_get_property_value(void* r)'),
      valueLen: lib.func('int xcb_get_property_value_length(void* r)'),
      change: lib.func('xcb_cookie xcb_change_property(void* c, uint8_t mode, uint32_t win, uint32_t prop, uint32_t type, uint8_t format, uint32_t len, const void* data)'),
      send: lib.func('xcb_cookie xcb_send_event(void* c, uint8_t propagate, uint32_t win, uint32_t mask, const void* ev)'),
      flush: lib.func('int xcb_flush(void* c)'),
      poll: lib.func('void* xcb_poll_for_event(void* c)'),
      broken: lib.func('int xcb_connection_has_error(void* c)'),
      fake: test.func('xcb_cookie xcb_test_fake_input(void* c, uint8_t type, uint8_t detail, uint32_t time, uint32_t root, int16_t x, int16_t y, uint8_t dev)'),
      keysyms: lib.func('xcb_cookie xcb_get_keyboard_mapping(void* c, uint8_t first, uint8_t count)'),
      keysymsReply: lib.func('void* xcb_get_keyboard_mapping_reply(void* c, xcb_cookie k, void* err)'),
      keysymsList: lib.func('void* xcb_get_keyboard_mapping_keysyms(void* r)'),
      keysymsLen: lib.func('int xcb_get_keyboard_mapping_keysyms_length(void* r)'),
      free
    }
    // ask to be told when the clipboard changes hands
    const ext = lib.func('void* xcb_get_extension_data(void* c, void* ext)')(c, fixes.symbol('xcb_xfixes_id', 'void*'))
    const copyEvent = koffi.decode(ext, 10, 'uint8_t') as number
    const ver = fixes.func('xcb_cookie xcb_xfixes_query_version(void* c, uint32_t major, uint32_t minor)')(c, 5, 0)
    const verReply = fixes.func('void* xcb_xfixes_query_version_reply(void* c, xcb_cookie k, void* err)')(c, ver, null)
    if (verReply) free(verReply)
    fixes.func('xcb_cookie xcb_xfixes_select_selection_input(void* c, uint32_t win, uint32_t sel, uint32_t mask)')(c, root, atom('CLIPBOARD'), 1)
    f.flush(c)
    x = { c, root, f, atom, koffi, copyEvent, idMask: koffi.decode(setup, 16, 'uint32_t'), minKey: koffi.decode(setup, 34, 'uint8_t'), maxKey: koffi.decode(setup, 35, 'uint8_t') }
  } catch (e) {
    failed = true
    console.warn('X11 helper unavailable', e)
  }
  return x
}

function read(win: number, name: string): Buffer | null {
  const a = load()
  if (!a) return null
  const r = a.f.propReply(a.c, a.f.prop(a.c, 0, win, a.atom(name), 0, 0, 4096), null)
  if (!r) return null
  const n = a.f.valueLen(r) as number
  const out = n ? Buffer.from(a.koffi.decode(a.f.value(r), a.koffi.array('uint8_t', n, 'Typed')) as Uint8Array) : null
  a.f.free(r)
  return out
}
const numbers = (b: Buffer | null): number[] => (b ? Array.from({ length: b.length >> 2 }, (_, i) => b.readUInt32LE(i * 4)) : [])

export const available = (): boolean => Boolean(load())
export const idOf = (w: BrowserWindow): number => w.getNativeWindowHandle().readUInt32LE()

/** The window in front. A Wayland program's shows as 0 or as a window of the desktop's that is not in
 *  allWindows(). */
export const activeWindow = (): number => numbers(read(load()?.root ?? 0, '_NET_ACTIVE_WINDOW'))[0] ?? 0

const GAME_CLASS = /^steam_app_2694490\0/ // Path of Exile 2 on Steam
const GAME_TITLE = /^Path of Exile 2$/
/** Is this window the game's? POE_COMPANION_GAMEWIN names a stand-in for tests. */
export function isGame(win: number): boolean {
  if (!win) return false
  const title = (read(win, '_NET_WM_NAME') ?? read(win, 'WM_NAME'))?.toString('utf8') ?? ''
  const test = process.env['POE_COMPANION_GAMEWIN']
  if (test) return title === test
  return GAME_TITLE.test(title) || GAME_CLASS.test(read(win, 'WM_CLASS')?.toString('latin1') ?? '')
}

export const allWindows = (): number[] => numbers(read(load()?.root ?? 0, '_NET_CLIENT_LIST'))
export const exists = (win: number): boolean => allWindows().includes(win)
export const minimized = (win: number): boolean => numbers(read(win, '_NET_WM_STATE')).includes(load()?.atom('_NET_WM_STATE_HIDDEN') ?? -1)

let game = 0
/** The game's window, 0 when it isn't running. */
export function gameWindow(): number {
  const all = allWindows()
  if (!all.includes(game) || !isGame(game)) game = all.find(isGame) ?? 0
  return game
}

/** Puts a window in front with keyboard focus, as a taskbar does. */
export function activate(win: number): boolean {
  const a = load()
  if (!a || !win) return false
  const ev = Buffer.alloc(32)
  ev.writeUInt8(33, 0) // ClientMessage
  ev.writeUInt8(32, 1)
  ev.writeUInt32LE(win, 4)
  ev.writeUInt32LE(a.atom('_NET_ACTIVE_WINDOW'), 8)
  ev.writeUInt32LE(2, 12) // asked for by the user, through a taskbar-like program
  a.f.send(a.c, 0, a.root, 0x180000, ev)
  return a.f.flush(a.c) > 0
}

/** Ties a window of ours to the game's, so the desktop keeps it above the game even while the game,
 *  which fills the screen, has focus. 0 unties it. */
export function attachTo(win: number, parent: number): void {
  const a = load()
  if (!a) return
  const v = Buffer.alloc(4)
  v.writeUInt32LE(parent || a.root)
  a.f.change(a.c, 0, win, a.atom('WM_TRANSIENT_FOR'), 33, 32, 1, v)
  a.f.flush(a.c)
}

/** KDE takes the clipboard over itself each time an X11 window (the game) comes to the front after a Wayland
 *  one. Nothing was copied then: what is in it is from before. The owner is a window of the window manager. */
function handedOver(owner: number): boolean {
  const wm = numbers(read(load()!.root, '_NET_SUPPORTING_WM_CHECK'))[0]
  const program = (id: number): number => (id & ~load()!.idMask) >>> 0
  return !owner || (wm !== undefined && program(owner) === program(wm))
}

/** Goes up by one with every copy, in any X11 program (the game is one). The clipboard itself is not read. */
export function copyCount(): number {
  const a = load()
  if (!a || a.f.broken(a.c)) return -1
  const owners: number[] = []
  for (let e = a.f.poll(a.c); e; e = a.f.poll(a.c)) {
    if (((a.koffi.decode(e, 'uint8_t') as number) & 0x7f) === a.copyEvent) owners.push(a.koffi.decode(e, 8, 'uint32_t') as number)
    a.f.free(e)
  }
  copies += owners.filter((o) => !handedOver(o)).length
  return copies
}

/** The key that types this X keysym on the player's layout. */
function keyFor(sym: number): number {
  const a = load()!
  const count = a.maxKey - a.minKey + 1
  const r = a.f.keysymsReply(a.c, a.f.keysyms(a.c, a.minKey, count), null)
  if (!r) return 0
  const n = a.f.keysymsLen(r) as number
  const list = a.koffi.decode(a.f.keysymsList(r), a.koffi.array('uint32_t', n, 'Typed')) as Uint32Array
  const at = list.indexOf(sym)
  a.f.free(r)
  return at < 0 ? 0 : a.minKey + Math.floor(at / (n / count))
}

/** Presses Ctrl+C once. The caller has made sure the game is in front. */
export function pressCopy(): boolean {
  const a = load()
  if (!a) return false
  const [ctrl, c] = [keyFor(0xffe3), keyFor(0x63)]
  if (!ctrl || !c) return false
  if (pressWith(ctrl - 8, c - 8)) return true // X numbers keys 8 higher than the kernel
  const key = (type: 2 | 3, code: number, wait: number): void => void a.f.fake(a.c, type, code, wait, 0, 0, 0, 0)
  key(2, ctrl, 0)
  key(2, c, 15)
  key(3, c, 30)
  key(3, ctrl, 15)
  return a.f.flush(a.c) > 0
}
