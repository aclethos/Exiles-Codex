// A list with user-named folders: "+ Add folder", each folder a collapsible dropdown, and items
// moved by dragging them onto a folder or with the folder button on the row.
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { FolderSet } from '../../../shared/types'

const DRAG = 'application/x-poe-folder-item'

/** What a row needs to take part: spread `drag` on its <li>, and show `menu` somewhere in it. */
export interface RowExtras {
  drag: { draggable: boolean; onDragStart: (e: DragEvent) => void }
  menu: ReactNode
}

function useOpen(key: string) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]))
  const toggle = (name: string, force?: boolean) =>
    setOpen((o) => {
      const n = new Set(o)
      if (force ?? !n.has(name)) n.add(name)
      else n.delete(name)
      localStorage.setItem(key, JSON.stringify([...n]))
      return n
    })
  return [open, toggle] as const
}

export default function FolderList<T>({
  items,
  keyOf,
  set,
  onChange,
  storeKey,
  scope,
  row,
  empty
}: {
  items: T[]
  keyOf: (t: T) => string
  set: FolderSet
  onChange: (s: FolderSet) => void
  storeKey: string // localStorage key for which folders are open
  scope: string // tells drags from different lists apart
  row: (t: T, x: RowExtras) => ReactNode
  empty?: ReactNode
}) {
  const [open, toggle] = useOpen(storeKey)
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const move = (key: string, folder: string | null) => {
    const assign = { ...set.assign }
    if (folder) assign[key] = folder
    else delete assign[key]
    onChange({ ...set, assign })
  }
  const add = () => {
    const n = text.trim()
    if (!n) return
    if (set.folders.some((f) => f.toLowerCase() === n.toLowerCase())) return setErr(`There's already a "${n}" folder`)
    setErr(null)
    onChange({ ...set, folders: [...set.folders, n] })
    toggle(n, true)
    setText('')
    setAdding(false)
  }
  const remove = (folder: string) =>
    onChange({ folders: set.folders.filter((f) => f !== folder), assign: Object.fromEntries(Object.entries(set.assign).filter(([, f]) => f !== folder)) })

  const drop = (folder: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG + scope)) return
      e.preventDefault()
      e.stopPropagation()
      setOver(folder ?? '')
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      const k = e.dataTransfer.getData(DRAG + scope)
      setOver(null)
      if (!k) return
      e.preventDefault()
      e.stopPropagation()
      move(k, folder)
      if (folder) toggle(folder, true)
    }
  })

  const extras = (t: T): RowExtras => {
    const k = keyOf(t)
    return {
      drag: {
        draggable: true,
        onDragStart: (e) => {
          e.dataTransfer.setData(DRAG + scope, k)
          e.dataTransfer.effectAllowed = 'move'
        }
      },
      menu: set.folders.length ? <MoveMenu folders={set.folders} current={set.assign[k]} onMove={(f) => move(k, f)} /> : null
    }
  }

  const loose = items.filter((t) => !set.assign[keyOf(t)])
  return (
    <div className="folder-list">
      <div className="cat-tools">
        {adding ? (
          <form className="row" onSubmit={(e) => (e.preventDefault(), add())}>
            <input className="input" autoFocus maxLength={40} placeholder="Folder name, e.g. Leveling" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)} />
            <button className="btn tiny primary" disabled={!text.trim()}>Add</button>
            <button type="button" className="btn tiny" onClick={() => setAdding(false)}>Cancel</button>
          </form>
        ) : (
          <button className="btn tiny" onClick={() => setAdding(true)}>+ Add folder</button>
        )}
        {err && <span className="bad small"> {err}</span>}
      </div>

      {set.folders.map((folder) => {
        const inside = items.filter((t) => set.assign[keyOf(t)] === folder)
        const isOpen = open.has(folder)
        return (
          <div key={folder} className="cat-group">
            <div className={`cat-head ${isOpen ? 'open' : ''} ${over === folder ? 'over' : ''}`} onClick={() => toggle(folder)} {...drop(folder)}>
              <span className="caret">{isOpen ? '▾' : '▸'}</span>
              <FolderIcon />
              <span className="cat-name">{folder}</span>
              <span className="muted small">{inside.length}</span>
              <span className="grow" />
              <button
                className="cat-x"
                title={`Remove the "${folder}" folder (the filters in it stay, just unsorted)`}
                onClick={(e) => {
                  e.stopPropagation()
                  remove(folder)
                }}
              >
                ×
              </button>
            </div>
            {isOpen && (
              <ul className="list cat-list">
                {inside.length === 0 && <li className="muted small cat-empty">Drag filters here, or use the folder button on a filter.</li>}
                {inside.map((t) => row(t, extras(t)))}
              </ul>
            )}
          </div>
        )
      })}

      <ul className={`list ${over === '' ? 'over' : ''}`} {...drop(null)}>
        {set.folders.length > 0 && loose.length > 0 && <li className="muted small cat-label">Not in a folder</li>}
        {loose.map((t) => row(t, extras(t)))}
        {!items.length && empty}
      </ul>
    </div>
  )
}

export function FolderIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden className="folder-ic">
      <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" d="M3.5 6.5h6l2 2h9v10h-17z" />
    </svg>
  )
}

function MoveMenu({ folders, current, onMove }: { folders: string[]; current?: string; onMove: (f: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="move-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button className="del-btn" title="Move to a folder" onClick={() => setOpen((o) => !o)}>
        <FolderIcon />
      </button>
      {open && (
        <ul className="move-menu">
          <li className="muted small">Move to…</li>
          {folders.map((f) => (
            <li key={f} className={f === current ? 'cur' : ''} onClick={() => (onMove(f), setOpen(false))}>
              {f}
            </li>
          ))}
          <li className={!current ? 'cur' : ''} onClick={() => (onMove(null), setOpen(false))}>
            No folder
          </li>
        </ul>
      )}
    </div>
  )
}
