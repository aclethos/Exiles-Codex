// The windows that aren't pinned (passive tree, filter editor, skill browser) behave like the overlay
// while the game is on screen: above it, and unknown to the taskbar, which Windows otherwise brings up
// over the game with them. Clicking the game puts them away; opening the overlay brings them back.
// With no game on screen, or while another program is in front, they are ordinary windows.
import { BrowserWindow } from 'electron'
import { frontWindow, gameOnScreen, keepAboveGame, putBehindFront, takingFocus } from './gameFocus'
import { getSettings } from './settings'

const mine = new Set<BrowserWindow>()
const away = new Set<BrowserWindow>() // hidden here, not closed: they come back with the overlay
const over = new WeakSet<BrowserWindow>()

/** Options a window is made with, so the taskbar never hears of it over the game. */
export const overGameOptions = (): Electron.BrowserWindowConstructorOptions => (gameOnScreen() ? { skipTaskbar: true, alwaysOnTop: true } : {})

function float(w: BrowserWindow): void {
  const on = gameOnScreen()
  if (on === over.has(w)) return
  on ? over.add(w) : over.delete(w)
  w.setSkipTaskbar(on)
  keepAboveGame(w)
  if (on) w.setAlwaysOnTop(true, 'screen-saver')
  else w.setAlwaysOnTop(false)
}

export function keepOverGame(w: BrowserWindow): void {
  mine.add(w)
  float(w)
  w.on('focus', () => float(w))
  w.on('show', () => away.delete(w))
  w.on('closed', () => {
    mine.delete(w)
    away.delete(w)
  })
}

/** The minimize button. Without a taskbar button a minimized window would be lost, so it is put away. */
export function minimizeWindow(w: BrowserWindow): void {
  if (!over.has(w)) return w.minimize()
  away.add(w)
  w.hide()
}

/** The overlay is opening: the windows left with the game's last click come back with it. */
export function bringBack(): void {
  for (const w of mine) {
    if (!away.has(w) && (over.has(w) || !gameOnScreen() || w.isMinimized())) continue
    float(w)
    w.showInactive()
  }
}

/** Call when a window of ours lost focus. */
export function onLeave(): void {
  setTimeout(() => {
    const front = frontWindow()
    if (front === 'ours' || front === 'none' || BrowserWindow.getAllWindows().some(takingFocus)) return
    for (const w of mine) {
      if (!over.has(w) || !w.isVisible()) continue
      if (front === 'game') {
        if (!getSettings().hideOnBlur) continue
        away.add(w)
        w.hide()
      } else {
        // another program: out of its way, and reachable from the taskbar again
        over.delete(w)
        w.setAlwaysOnTop(false)
        w.setSkipTaskbar(false)
        putBehindFront(w)
      }
    }
  }, 150)
}
