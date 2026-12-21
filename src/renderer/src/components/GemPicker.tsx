// Searchable dropdown of gems: type to filter, arrows + Enter to pick, Esc to close.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { GemInfo } from '../../../shared/types'

export default function GemPicker({
  options,
  placeholder,
  onPick,
  empty = 'Nothing matches',
  wide
}: {
  options: GemInfo[]
  placeholder: string
  onPick: (gem: GemInfo) => void
  empty?: string
  wide?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return options
    const starts = options.filter((o) => o.name.toLowerCase().startsWith(s))
    const has = options.filter((o) => !o.name.toLowerCase().startsWith(s) && o.name.toLowerCase().includes(s))
    return [...starts, ...has]
  }, [q, options])

  useEffect(() => setHi(0), [q, open])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  useEffect(() => {
    list.current?.children[hi]?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  function pick(g: GemInfo) {
    onPick(g)
    setQ('')
    setOpen(false)
  }

  return (
    <div ref={box} className={`gem-picker ${wide ? 'wide' : ''}`}>
      <input
        className="input"
        placeholder={placeholder}
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setOpen(true), setHi((h) => Math.min(h + 1, shown.length - 1)))
          else if (e.key === 'ArrowUp') (e.preventDefault(), setHi((h) => Math.max(h - 1, 0)))
          else if (e.key === 'Enter' && open && shown[hi]) (e.preventDefault(), pick(shown[hi]))
          else if (e.key === 'Escape') setOpen(false)
        }}
      />
      <span className="gem-picker-caret" onMouseDown={(e) => (e.preventDefault(), setOpen((o) => !o))}>▾</span>
      {open && (
        <ul ref={list} className="gem-picker-list">
          {shown.length === 0 && <li className="muted">{empty}</li>}
          {shown.map((g, i) => (
            <li
              key={g.id}
              className={i === hi ? 'hi' : ''}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(g)
              }}
            >
              <span className={`gem-dot c-${g.color}`} />
              {g.name}
              {g.kind === 'spirit' && <span className="muted small"> · spirit</span>}
              {g.kind === 'active' && options.some((o) => o.kind === 'support') && <span className="muted small"> · skill</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
