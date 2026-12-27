// Reads the controller on Linux through SDL, which knows the button layout of every common pad. It
// answers in XInput's terms, so gamepad.ts works the same on both systems. It only reads.
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

type Fn = (...a: any[]) => any
const EMPTY = 1167 // XInput's "no controller in this slot"
// SDL's button numbers, in the order of XInput's bits
const BITS: [sdl: number, xinput: number][] = [
  [0, 0x1000], [1, 0x2000], [2, 0x4000], [3, 0x8000], // A B X Y
  [4, 0x20], [5, 0x400], [6, 0x10], // View, Guide, Menu
  [7, 0x40], [8, 0x80], [9, 0x100], [10, 0x200], // stick clicks, LB, RB
  [11, 1], [12, 2], [13, 4], [14, 8] // up down left right
]

export function sdlReader(): ((slot: number, out: Record<string, number>) => number) | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi')
  const own = join(app.getAppPath(), 'vendor', 'linux', 'libSDL3.so.0')
  const lib = koffi.load(existsSync(own) ? own : 'libSDL3.so.0')
  const hint: Fn = lib.func('bool SDL_SetHint(const char* name, const char* value)')
  hint('SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS', '1')
  hint('SDL_NO_SIGNAL_HANDLERS', '1')
  if (!lib.func('bool SDL_Init(uint32_t flags)')(0x2000)) throw new Error(lib.func('const char* SDL_GetError()')())
  lib.func('void SDL_SetGamepadEventsEnabled(bool on)')(false)
  lib.func('void SDL_SetJoystickEventsEnabled(bool on)')(false)
  const pump: Fn = lib.func('void SDL_PumpEvents()')
  const flush: Fn = lib.func('void SDL_FlushEvents(uint32_t from, uint32_t to)')
  const update: Fn = lib.func('void SDL_UpdateGamepads()')
  const list: Fn = lib.func('void* SDL_GetGamepads(_Out_ int* count)')
  const free: Fn = lib.func('void SDL_free(void* p)')
  const open: Fn = lib.func('void* SDL_OpenGamepad(uint32_t id)')
  const close: Fn = lib.func('void SDL_CloseGamepad(void* pad)')
  const connected: Fn = lib.func('bool SDL_GamepadConnected(void* pad)')
  const button: Fn = lib.func('bool SDL_GetGamepadButton(void* pad, int b)')
  const axis: Fn = lib.func('int16_t SDL_GetGamepadAxis(void* pad, int a)')
  let pads: unknown[] = []

  /** Opens every pad there is. With Steam running a pad can be there twice (Steam's copy of it): the
   *  one being used is the one that counts, see below. */
  const scan = (): void => {
    pump()
    flush(0, 0xffff)
    const n = [0]
    const p = list(n)
    const ids = p && n[0] ? [...(koffi.decode(p, koffi.array('uint32_t', n[0], 'Typed')) as Uint32Array)] : []
    if (p) free(p)
    pads.forEach((x) => close(x))
    pads = ids.map((id) => open(id)).filter(Boolean)
  }
  const stateOf = (p: unknown) => ({
    b: BITS.reduce((b, [sdl, bit]) => (button(p, sdl) ? b | bit : b), 0),
    lt: axis(p, 4) >> 7,
    rt: axis(p, 5) >> 7,
    lx: axis(p, 0),
    ly: Math.max(-32768, -axis(p, 1) - 1), // SDL counts down as positive
    rx: axis(p, 2),
    ry: Math.max(-32768, -axis(p, 3) - 1)
  })
  const busy = (s: ReturnType<typeof stateOf>): boolean => Boolean(s.b || s.lt > 30 || s.rt > 30 || Math.max(Math.abs(s.lx), Math.abs(s.ly), Math.abs(s.rx), Math.abs(s.ry)) > 12000)

  let current: unknown = null
  let lastLook = 0
  return (slot, out) => {
    if (slot !== 0) return EMPTY
    const now = Date.now()
    update()
    if (!pads.some((p) => connected(p))) {
      current = null
      if (now - lastLook < 1500) return EMPTY
      lastLook = now
      scan()
      if (!pads.length) return EMPTY
      update()
    } else if (now - lastLook > 5000 && !busy(stateOf(current ?? pads[0]))) {
      // a second one plugged in, or Steam's copy appearing
      lastLook = now
      const n = [0]
      const p = list(n)
      if (p) free(p)
      if (n[0] !== pads.length) {
        current = null
        scan()
        update()
      }
    }
    const live = pads.filter((p) => connected(p))
    if (!live.length) return EMPTY
    if (!current || !live.includes(current)) current = live[0]
    let s = stateOf(current)
    if (!busy(s)) {
      const other = live.find((p) => p !== current && busy(stateOf(p)))
      if (other) s = stateOf((current = other))
    }
    Object.assign(out, s)
    return 0
  }
}
