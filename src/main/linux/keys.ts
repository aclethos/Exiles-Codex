// The one key press the app makes for a controller player (Ctrl+C, see padCopy.ts), through a small
// virtual keyboard. Asking the X server instead makes KDE stop the game with a "wants to control your
// computer" question, so that is only the fallback where /dev/uinput isn't open to the player (Steam's
// controller rules open it).
import { closeSync, openSync, writeSync } from 'node:fs'
import { APP_NAME } from '../../shared/brand'

let fd = -1
let tried = false

/** Makes the keyboard. Done ahead of the first press: the desktop needs a moment to notice it. */
export function openKeys(): boolean {
  // POE_COMPANION_NO_UINPUT: self-tests in a hidden desktop must not type into the real one.
  if (tried || process.platform !== 'linux' || process.env['POE_COMPANION_NO_UINPUT']) return fd >= 0
  tried = true
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const libc = koffi.load('libc.so.6')
    const set = libc.func('int ioctl(int fd, unsigned long request, ...)')
    fd = openSync('/dev/uinput', 'w')
    const ok = (r: number): void => {
      if (r < 0) throw new Error('uinput refused')
    }
    ok(set(fd, 0x40045564, 'int', 1)) // key events
    for (let k = 1; k < 128; k++) ok(set(fd, 0x40045565, 'int', k)) // an ordinary keyboard's keys, or it isn't taken for one
    const setup = Buffer.alloc(92)
    setup.writeUInt16LE(6, 0) // a virtual device
    setup.writeUInt16LE(1, 2)
    setup.writeUInt16LE(1, 4)
    setup.write(`${APP_NAME} copy key`, 8, 79, 'latin1')
    ok(set(fd, 0x405c5503, 'void*', setup))
    ok(set(fd, 0x5501, 'int', 0))
  } catch (e) {
    console.warn('virtual keyboard unavailable, using the X server', e)
    closeKeys()
  }
  return fd >= 0
}

/** Holds the first key while pressing the second once. False: no virtual keyboard. */
export function pressWith(hold: number, key: number): boolean {
  if (!openKeys()) return false
  const send = (code: number, value: number): void => {
    const b = Buffer.alloc(48) // the event, then "that's all" (zeros)
    b.writeUInt16LE(1, 16)
    b.writeUInt16LE(code, 18)
    b.writeInt32LE(value, 20)
    writeSync(fd, b)
  }
  send(hold, 1)
  setTimeout(() => send(key, 1), 15)
  setTimeout(() => send(key, 0), 45)
  setTimeout(() => send(hold, 0), 60)
  return true
}

export function closeKeys(): void {
  if (fd >= 0) closeSync(fd) // the device goes with it
  fd = -1
}
