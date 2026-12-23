// A text box that suggests item names (or classes) as you type, on the book's own paper list instead of
// the system's. Arrow keys and Enter pick from it, as does a click; Enter alone takes what was typed.
import { createContext, useContext, useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'

/** What there is to suggest; the editor provides it. */
export const NamesCtx = createContext<{ bases: string[]; classes: string[] }>({ bases: [], classes: [] })
const MOST = 60

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'list'> & {
  value: string
  from?: 'bases' | 'classes'
  onChange: (v: string) => void
  onPick: (v: string) => void
}

export default function NameInput({ value, from, onChange, onPick, onKeyDown, onBlur, ...rest }: Props) {
  const names = useContext(NamesCtx)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(-1)
  const q = value.trim().toLowerCase()
  const found = open && q && from ? names[from].filter((n) => n.toLowerCase().includes(q)) : []
  const hits = [...found.filter((n) => n.toLowerCase().startsWith(q)), ...found.filter((n) => !n.toLowerCase().startsWith(q))].slice(0, MOST)

  useEffect(() => {
    if (!open) return
    // it hangs under the box, so it goes when the page beneath it moves
    const away = (e: Event) => !list.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('scroll', away, true)
    window.addEventListener('resize', away)
    return () => {
      window.removeEventListener('scroll', away, true)
      window.removeEventListener('resize', away)
    }
  }, [open])
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) // (returns a promise, which an effect mustn't)
  }, [at])

  const pick = (v: string) => {
    setOpen(false)
    setAt(-1)
    onPick(v)
  }
  const r = hits.length ? input.current?.getBoundingClientRect() : undefined
  const up = r && r.bottom + 230 > innerHeight && r.top > innerHeight - r.bottom
  return (
    <>
      <input
        {...rest}
        ref={input}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setAt(-1)
        }}
        onKeyDown={(e) => {
          if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            setAt((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + hits.length) % hits.length)
          } else if (hits.length && e.key === 'Escape') {
            e.stopPropagation()
            setOpen(false)
          } else if (e.key === 'Enter' && hits[at]) {
            e.preventDefault()
            pick(hits[at])
          } else {
            if (e.key === 'Enter') setOpen(false)
            onKeyDown?.(e)
          }
        }}
        onBlur={(e) => {
          setOpen(false)
          onBlur?.(e)
        }}
      />
      {r &&
        createPortal(
          <div
            className="gs-list names"
            ref={list}
            style={{ left: r.left, width: Math.max(r.width, 230), maxHeight: Math.min(300, (up ? r.top : innerHeight - r.bottom) - 14), ...(up ? { bottom: innerHeight - r.top + 3 } : { top: r.bottom + 3 }) }}
            onMouseDown={(e) => e.preventDefault()} // the box keeps the typing
          >
            {hits.map((n, i) => (
              <button key={n} type="button" tabIndex={-1} className={`gs-opt${i === at ? ' on' : ''}`} onClick={() => pick(n)}>
                <span>{n}</span>
              </button>
            ))}
          </div>,
          input.current!.closest('.fx') ?? document.body
        )}
    </>
  )
}
