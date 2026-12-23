// A set of tiers: one row each, holding its items as they drop. Items are dragged between rows, or
// moved with the list in the side panel (which is how the controller does it).
import { useState } from 'react'
import { blockStyle, type FBlock } from '../../../shared/filterModel'
import type { Tier } from '../../../shared/filterTiers'
import { EffectSquares, ItemLabel } from './Label'
import NameInput from './NameInput'
import { BASE_DRAG, RuleTools, dropTarget, type CardProps } from './RuleCard'

const FEW = 30

export interface BoardProps {
  tiers: Tier[]
  readOnly: boolean
  sel: { id: number; base?: string } | null
  find: string
  onSelect: (id: number, base?: string) => void
  onDrop: (to: Tier, from: number, base: string) => void
  onAddTier: () => void
  tools: (b: FBlock) => CardProps
}

export default function TierBoard(p: BoardProps) {
  return (
    <div className="tiers">
      {p.tiers.map((t) => (
        <TierRow key={t.b.id} t={t} {...p} />
      ))}
      {!p.readOnly && (
        <button className="btn small tiers-add" onClick={p.onAddTier}>
          Add a tier
        </button>
      )}
    </div>
  )
}

function TierRow({ t, readOnly, sel, find, onSelect, onDrop, tools }: BoardProps & { t: Tier }) {
  const [over, setOver] = useState(false)
  const [all, setAll] = useState(false)
  const [add, setAdd] = useState('')
  const on = sel?.id === t.b.id
  const hidden = t.b.vis === 'Hide'
  const f = find.trim().toLowerCase()
  const items = f ? t.items.filter((v) => v.toLowerCase().includes(f)) : t.items
  const shown = all || f ? items : items.slice(0, FEW)
  // a tier holding items but switched off by hand takes nothing: they'd vanish from the filter
  const off = Boolean(t.b.disabled && !t.empty)
  const style = blockStyle(t.b)
  const put = (v = add) => {
    if (v.trim()) onDrop(t, -1, v.trim())
    setAdd('')
  }

  return (
    <div className={`tier${on ? ' sel' : ''}${over ? ' over' : ''}${off ? ' off' : ''}`} id={`rule-${t.b.id}`} {...dropTarget(readOnly || off, setOver, (from, v) => onDrop(t, from, v))}>
      <button type="button" className="tier-head" title={t.b.tier ? `“${t.b.tier}” in the filter file` : undefined} onClick={() => onSelect(t.b.id)}>
        <EffectSquares style={style} />
        <small>
          {t.items.length} item{t.items.length === 1 ? '' : 's'}
          {off ? ', switched off' : hidden ? ', not shown' : ''}
        </small>
        <b>{t.name}</b>
      </button>
      <div className="tier-items">
        {shown.map((v) => (
          <span
            key={v}
            className="tier-item"
            draggable={!readOnly}
            onDragStart={(e) => {
              e.dataTransfer.setData(BASE_DRAG, JSON.stringify({ from: t.b.id, value: v }))
              e.dataTransfer.effectAllowed = 'move'
            }}
          >
            <ItemLabel style={style} text={v} hidden={hidden || off} beam={false} selected={on && sel?.base === v} onClick={() => onSelect(t.b.id, v)} />
          </span>
        ))}
        {items.length > shown.length && <button className="btn tiny" onClick={() => setAll(true)}>{items.length - shown.length} more</button>}
        {all && !f && items.length > FEW && <button className="btn tiny" onClick={() => setAll(false)}>Show fewer</button>}
        {!t.items.length && <span className="muted small">{readOnly ? 'Nothing here' : 'Nothing here yet. Drag an item in.'}</span>}
        {on && !readOnly && !off && (
          <NameInput
            className="input tier-add"
            from="bases"
            placeholder="Add an item…"
            value={add}
            onChange={setAdd}
            onPick={put}
            onKeyDown={(e) => e.key === 'Enter' && put()}
          />
        )}
      </div>
      {on && !sel?.base && (
        <div className="tier-tools">
          <RuleTools {...tools(t.b)} tier empty={t.empty} />
        </div>
      )}
    </div>
  )
}
