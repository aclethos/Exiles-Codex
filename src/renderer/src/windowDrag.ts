// Moves the app's windows by their headers. Windows' own drag strips (-webkit-app-region) always show the
// system's arrow, which no page can change, so the page notices the press and the main process moves the
// window along with the mouse: the game's cursor stays. CSS marks what drags: --win-drag: yes / no, and
// as it inherits, the nearest setting around the pointer counts.
const CONTROLS = "button, input, select, textarea, a[href], summary, label, [role='button'], [draggable='true']"

const drags = (e: Event): Element | null => {
  const el = e.target as Element | null
  return el?.closest && !el.closest(CONTROLS) && getComputedStyle(el).getPropertyValue('--win-drag').trim() === 'yes' ? el : null
}

export function useWindowDrag(): void {
  let on = false
  const stop = () => {
    if (on) void window.poe.ui.drag(false)
    on = false
  }
  document.addEventListener('pointerdown', (e) => {
    const el = e.button === 0 && !e.defaultPrevented ? drags(e) : null
    if (!el) return
    on = true
    el.setPointerCapture(e.pointerId) // the release still comes here when the mouse outruns the window
    void window.poe.ui.drag(true)
  })
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(t, stop, true)
  // double-clicking a title bar maximizes, in the windows that have that button
  document.addEventListener('dblclick', (e) => {
    if (drags(e) && document.querySelector('.win-max')) void window.poe.ui.window('maximize')
  })
}
