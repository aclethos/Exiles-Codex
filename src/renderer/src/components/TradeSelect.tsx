// A dropdown like the trade window's: a dark box with a grey rim that you can type in to narrow the
// list, which lies over the page. Rows are buttons, so the controller moves through them.
import { useEffect, useRef, useState } from 'react'
import { padCurrent, padFocus } from '../pad'
import type { GameGroup } from './GameSelect'

/** Lists longer than this start with their groups folded, until something is typed. */
const LONG = 150

export default function TradeSelect({ value, groups, placeholder, title, plus, onChange }: {
  value: string
  groups: GameGroup[]
  placeholder: string
  title?: string
  /** the "+ Add…" kind: its hint sits in the middle and nothing stays chosen */
  plus?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [shown, setShown] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const all = groups.flatMap((g) => g.options)
  const cur = all.find((o) => o.value === value)
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const fold = all.length > LONG && !words.length
  // a group's own name counts too, so "bows" lists every bow
  const found = groups
    .map((g) => ({ ...g, options: words.length ? g.options.filter((o) => words.every((w) => `${g.label} ${o.label}`.toLowerCase().includes(w))) : g.options }))
    .filter((g) => g.options.length)

  function show(): void {
    setQ('')
    setShown(groups.find((g) => g.options.some((o) => o.value === value))?.label ?? null)
    setOpen(true)
  }
  function close(refocus = true): void {
    setOpen(false)
    if (refocus && padCurrent()) requestAnimationFrame(() => head.current && padFocus(head.current))
  }
  function pick(v: string): void {
    onChange(v)
    close()
  }

  useEffect(() => {
    if (!open) return
    // B / Escape closes the list before the window around it
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    const outside = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) close(false)
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('mousedown', outside, true)
    requestAnimationFrame(() => {
      const on = list.current?.querySelector<HTMLElement>('.ts-opt.on')
      if (on && list.current) list.current.scrollTop = on.offsetTop - list.current.clientHeight / 2
      list.current?.scrollIntoView({ block: 'nearest' })
      const first = on ?? list.current?.querySelector<HTMLElement>('button')
      if (padCurrent() && first) padFocus(first)
    })
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('mousedown', outside, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <div className={`ts${open ? ' open' : ''}${plus ? ' plus' : ''}`} ref={box} data-pad-closable={open || undefined}>
      {open ? (
        <input
          className="ts-head"
          autoFocus
          value={q}
          placeholder={cur?.label ?? placeholder}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            const o = found[0]?.options[0]
            if (e.key === 'Enter' && words.length && o) pick(o.value)
          }}
        />
      ) : (
        <button ref={head} type="button" className={`ts-head${cur ? ' set' : ''}`} title={title} onClick={show}>
          <span>{cur?.label ?? placeholder}</span>
        </button>
      )}
      {open && (
        <div className="ts-list" ref={list}>
          {!found.length && <div className="ts-none">No matches</div>}
          {found.map((g) => (
            <div key={g.label}>
              {g.label &&
                (fold ? (
                  <button type="button" className={`ts-group fold${shown === g.label ? ' open' : ''}`} aria-expanded={shown === g.label} onClick={() => setShown(shown === g.label ? null : g.label)}>{g.label}</button>
                ) : (
                  <div className="ts-group">{g.label}</div>
                ))}
              {(!fold || !g.label || shown === g.label) &&
                g.options.map((o) => (
                  <button key={o.value} type="button" className={`ts-opt${o.value === value ? ' on' : ''}`} onClick={() => pick(o.value)}>
                    <span>{o.label}</span>
                    {o.note && <small>{o.note}</small>}
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
