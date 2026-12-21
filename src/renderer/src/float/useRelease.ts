import { useEffect } from 'react'

/** When the mouse leaves this window, give the keyboard back to the game (unless typing or picking). */
export function useRelease() {
  useEffect(() => {
    const leave = () => {
      const a = document.activeElement
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return
      if (document.hasFocus()) window.poe.ui.release()
    }
    document.documentElement.addEventListener('mouseleave', leave)
    return () => document.documentElement.removeEventListener('mouseleave', leave)
  }, [])
}
