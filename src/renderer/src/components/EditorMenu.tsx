// The controller's Start menu for the editor windows (passive tree, filter editor), drawn like the
// game's own Game Menu: Resume, Undo, Revert, Save, Close Window. The actions press the window's own
// toolbar buttons (marked data-pad-action), so they do exactly what those do. Closing the window hands
// the controller back to the companion panel.
import { useEffect, useReducer, useRef, useState } from 'react'
import { padFocus, padResume } from '../pad'
import padA from '../assets/game/pad/a.png'
import padB from '../assets/game/pad/b.png'
import padL from '../assets/game/pad/ls.png'

type Action = 'undo' | 'revert' | 'save'
const tool = (a: Action) => document.querySelector<HTMLButtonElement>(`[data-pad-action="${a}"]`)
const can = (a: Action) => {
  const b = tool(a)
  return Boolean(b && !b.disabled)
}

export default function EditorMenu({ title }: { title: string }) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false) // asked to close with unsaved changes
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const box = useRef<HTMLDivElement>(null)

  const close = () => {
    setOpen(false)
    setClosing(false)
    padResume()
  }

  // Start toggles it (pad.ts sends 'pad-start' and leaves it to us when we take it)
  useEffect(() => {
    const onStart = (e: Event) => {
      e.preventDefault()
      setOpen((o) => {
        if (o) padResume()
        return !o
      })
      setClosing(false)
    }
    addEventListener('pad-start', onStart)
    return () => removeEventListener('pad-start', onStart)
  }, [])

  // B (Escape) backs out of the menu without reaching the editor underneath
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      if (closing) setClosing(false)
      else close()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [open, closing])

  // highlight the first thing you can press, as the game does
  useEffect(() => {
    if (!open) return
    requestAnimationFrame(() => {
      const b = box.current?.querySelector<HTMLElement>(closing ? '.em-danger' : 'button:not(:disabled)')
      if (b) padFocus(b)
    })
  }, [open, closing])

  if (!open) return null
  const dirty = can('save') || can('revert')
  const run = (a: Action, stay = false) => {
    tool(a)?.click()
    if (stay) setTimeout(refresh, 50)
    else close()
  }

  return (
    <div className="em-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="em" ref={box} role="dialog" aria-label={`${title} menu`}>
        <div className="em-head">
          <div className="em-plaque">{title}</div>
        </div>
        <div className="em-body">
          {closing ? (
            <>
              <p className="em-warn">You have unsaved changes. Close anyway?</p>
              <button className="btn em-btn em-danger" onClick={() => void window.poe.pad.closeWindow()}>
                Close without saving
              </button>
              {can('save') && (
                <button
                  className="btn em-btn"
                  onClick={() => {
                    tool('save')?.click()
                    setTimeout(() => void window.poe.pad.closeWindow(), 400)
                  }}
                >
                  Save and close
                </button>
              )}
              <button className="btn em-btn" onClick={() => setClosing(false)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button className="btn em-btn" onClick={close}>
                Resume
              </button>
              <div className="em-gap" />
              <button className="btn em-btn" disabled={!can('undo')} onClick={() => run('undo', true)}>
                Undo
              </button>
              <button className="btn em-btn" disabled={!can('revert')} onClick={() => run('revert')}>
                Revert
              </button>
              <button className="btn em-btn" disabled={!can('save')} onClick={() => run('save')}>
                Save
              </button>
              <div className="em-gap" />
              <button className="btn em-btn" onClick={() => (dirty ? setClosing(true) : void window.poe.pad.closeWindow())}>
                Close Window
              </button>
            </>
          )}
        </div>
        <div className="em-hints">
          <span>
            <img src={padA} alt="" /> Select
          </span>
          <span>
            <img src={padB} alt="" /> Back
          </span>
          <span>
            <img src={padL} alt="" /> Navigate
          </span>
        </div>
      </div>
    </div>
  )
}
