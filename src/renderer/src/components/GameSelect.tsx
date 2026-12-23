// A dropdown in the game's style, in place of the system's select list: it opens downward, in the
// page (so a scrolling window never clips it), and its groups (Bow, Crossbow…) fold with the game's
// arrow. Every row is a button, so the controller moves through it; B or Escape closes it first.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { padCurrent, padFocus } from '../pad'

export interface GameOption {
  value: string
  label: string
  note?: string
}
export interface GameGroup {
  label: string
  options: GameOption[]
  /** two colours (left, right) its rows may be drawn in, as --c1 and --c2 */
  colors?: [string, string]
}

export default function GameSelect({
  value,
  groups,
  placeholder,
  empty,
  disabled,
  title,
  onChange
}: {
  value: string
  groups: GameGroup[]
  placeholder: string
  /** a first row that clears the choice, e.g. "No prefix" */
  empty?: string
  disabled?: boolean
  title?: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLButtonElement>(null)
  const all = groups.flatMap((g) => g.options)
  const cur = all.find((o) => o.value === value)
  const grouped = groups.length > 1 || Boolean(groups[0]?.label)

  function show() {
    // groups start folded, except the one holding the current choice (or the only one)
    setFolded(new Set(groups.length > 1 ? groups.filter((g) => !g.options.some((o) => o.value === value)).map((g) => g.label) : []))
    setOpen(true)
  }
  function close(refocus = true) {
    setOpen(false)
    if (refocus && padCurrent()) requestAnimationFrame(() => head.current && padFocus(head.current))
  }
  function pick(v: string) {
    onChange(v)
    close()
  }

  useEffect(() => {
    if (!open) return
    // B / Escape closes the list before the window around it
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    const outside = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close(false)
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('mousedown', outside, true)
    // the controller goes into the list, on the current choice when there is one
    if (padCurrent())
      requestAnimationFrame(() => {
        const b = box.current?.querySelector<HTMLElement>('.gs-opt.on') ?? box.current?.querySelector<HTMLElement>('.gs-list button')
        if (b) padFocus(b)
      })
    requestAnimationFrame(() => box.current?.querySelector('.gs-opt.on')?.scrollIntoView({ block: 'nearest' }))
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('mousedown', outside, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const toggle = (label: string) =>
    setFolded((f) => {
      const n = new Set(f)
      if (n.has(label)) n.delete(label)
      else n.add(label)
      return n
    })

  return (
    <div className={`gs${open ? ' open' : ''}`} ref={box}>
      <button ref={head} type="button" className="input gs-head" disabled={disabled} title={title} onClick={() => (open ? close() : show())}>
        <span className={cur ? '' : 'muted'}>{cur ? cur.label : placeholder}</span>
        {cur?.note && <span className="gs-note">{cur.note}</span>}
      </button>
      {open && (
        <div className="gs-list">
          {empty && (
            <button type="button" className={`gs-opt${value ? '' : ' on'}`} onClick={() => pick('')}>
              <span className="muted">{empty}</span>
            </button>
          )}
          {groups.map((g) => {
            const isOpen = !grouped || !folded.has(g.label)
            return (
              <div
                key={g.label}
                className={`gs-group${g.options.some((o) => o.value === value) ? ' picked' : ''}`}
                style={g.colors && ({ '--c1': g.colors[0], '--c2': g.colors[1] } as CSSProperties)}
              >
                {grouped && (
                  <button type="button" className={`gs-group-head${isOpen ? ' open' : ''}`} onClick={() => toggle(g.label)} aria-expanded={isOpen} title={isOpen ? 'Collapse' : 'Expand'}>
                    <span className="gs-group-name">{g.label}</span>
                    <span className="gs-count">{g.options.length}</span>
                    <span className="gs-fold" />
                  </button>
                )}
                {isOpen &&
                  g.options.map((o) => (
                    <button key={o.value} type="button" className={`gs-opt${grouped ? ' in' : ''}${o.value === value ? ' on' : ''}`} onClick={() => pick(o.value)}>
                      <span>{o.label}</span>
                      {o.note && <span className="gs-note">{o.note}</span>}
                    </button>
                  ))}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
