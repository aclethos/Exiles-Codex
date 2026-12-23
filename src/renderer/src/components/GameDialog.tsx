// A window over the panel in the game's style (the Start menu's frame and title plaque). The
// controller stays inside it while it's open; B or Escape closes it.
import { useEffect, useRef, type ReactNode } from 'react'
import { padCurrent, padFocus, padResume, usePadConnected } from '../pad'
import PadIcon from './PadIcon'

export default function GameDialog({ title, width = 460, onClose, children }: { title: string; width?: number; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const pad = usePadConnected()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    // the controller comes back to what opened this window
    const back = padCurrent()
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // a list box or search box inside handles its own Escape first
      if (e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', key)
    requestAnimationFrame(() => {
      const first = box.current?.querySelector<HTMLElement>('[data-autofocus], .gd-body input, .gd-body select, .gd-body textarea, .gd-body button:not(:disabled)')
      if (first) padFocus(first)
    })
    return () => {
      window.removeEventListener('keydown', key)
      if (back) requestAnimationFrame(() => (document.contains(back) ? padFocus(back) : padResume()))
      else padResume()
    }
  }, [])

  return (
    <div className="em-backdrop gd-backdrop" data-pad-closable onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div className="em gd" ref={box} role="dialog" aria-label={title} style={{ width }}>
        <div className="em-head">
          <div className="em-plaque">{title}</div>
          <button className="close-x gd-close" title="Close" onClick={() => close.current()}>
            Close
          </button>
        </div>
        <div className="gd-body">{children}</div>
        {pad && (
          <div className="em-hints">
            <span><PadIcon action="stickL" />Navigate</span>
            <span><PadIcon action="select" />Select</span>
            <span><PadIcon action="back" />Close</span>
          </div>
        )}
      </div>
    </div>
  )
}
