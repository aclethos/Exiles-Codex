import { useEffect, useRef } from 'react'

/**
 * When locked, clicks pass through the window to the game, except over elements marked
 * data-grab (the title bar), which take the mouse back while the pointer is on them.
 */
export function useClickThrough(locked: boolean) {
  const over = useRef(false)
  useEffect(() => {
    window.poe.ui.clickThrough(locked)
    if (!locked) return
    const move = (e: MouseEvent) => {
      const grab = Boolean((e.target as HTMLElement | null)?.closest('[data-grab]'))
      if (grab !== over.current) {
        over.current = grab
        window.poe.ui.clickThrough(!grab)
      }
    }
    window.addEventListener('mousemove', move)
    return () => {
      window.removeEventListener('mousemove', move)
      over.current = false
      window.poe.ui.clickThrough(false)
    }
  }, [locked])
}
