// One filter rule ("block") on a line of its own, and the editors for its conditions. How it looks is
// edited in the panel at the side (StylePanel). Base type chips can be dragged onto other rules.
import { useState, type DragEvent } from 'react'
import {
  BOOL_CONDS,
  CONDITIONS,
  RARITIES,
  STRING_CONDS,
  blockLabel,
  blockLines,
  blockStyle,
  makeLine,
  reparseBlock,
  touch,
  type FBlock,
  type FLine,
  type Visibility
} from '../../../shared/filterModel'
import { ruleWords } from '../../../shared/filterTiers'
import GameSelect, { type GameGroup } from '../components/GameSelect'
import { EffectSquares, ItemLabel } from './Label'
import NameInput from './NameInput'

export const BASE_DRAG = 'application/x-filter-base'

export interface CardProps {
  b: FBlock
  open: boolean // its conditions are showing
  readOnly: boolean
  canUp: boolean
  canDown: boolean
  onToggle: () => void
  onConditions: () => void
  onChange: (b: FBlock) => void
  onMove: (dir: -1 | 1) => void
  onDuplicate: () => void
  onDelete: () => void
  onDropBase: (fromId: number, value: string) => void
}

/** A plain list of choices for a drop-down: the values themselves, or [value, label]. */
const flat = (l: (string | [string, string])[]): GameGroup[] => [{ label: '', options: l.map((o) => (typeof o === 'string' ? { value: o, label: o } : { value: o[0], label: o[1] })) }]
const NUM_OPS = ['=', '!=', '<', '<=', '>', '>=']
const STR_OPS: [string, string][] = [
  ['', 'contains'],
  ['==', 'is exactly'],
  ['!=', 'is not']
]

export function problemsOf(b: FBlock): string[] {
  const p: string[] = []
  for (const c of b.conds) {
    if (!c.values.length && c.count == null) p.push(`${c.key} has no values`)
    if (!STRING_CONDS.has(c.key) && !BOOL_CONDS.has(c.key) && c.key !== 'Rarity' && c.values.some((v) => Number.isNaN(Number(v)))) p.push(`${c.key} needs numbers`)
  }
  return p
}

/** The bar's Show / Small / Hide switch, for one rule. */
export function VisSwitch({ b, disabled, onChange }: { b: FBlock; disabled?: boolean; onChange: (v: Visibility) => void }) {
  return (
    <span className="fx-switch" role="group" aria-label="Show, small label or hide">
      {(['Show', 'Minimal', 'Hide'] as Visibility[]).map((v) => (
        <button key={v} type="button" className={b.vis === v ? 'on' : ''} disabled={disabled} title={v === 'Minimal' ? 'Show it with a small label' : v} onClick={() => b.vis !== v && onChange(v)}>
          {v === 'Minimal' ? 'Small' : v}
        </button>
      ))}
    </span>
  )
}

/** Rules and tiers take items dragged from other rules and tiers. */
export function dropTarget(readOnly: boolean, setOver: (v: boolean) => void, onDrop: (from: number, value: string) => void) {
  return {
    onDragOver: (e: DragEvent) => {
      if (readOnly || !e.dataTransfer.types.includes(BASE_DRAG)) return
      e.preventDefault()
      setOver(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      setOver(false)
      const raw = e.dataTransfer.getData(BASE_DRAG)
      if (!raw) return
      e.preventDefault()
      const { from, value } = JSON.parse(raw) as { from: number; value: string }
      onDrop(from, value)
    }
  }
}

/** One rule on one line: its label, what it catches, and whether it shows. Selected, it opens up. */
export default function RuleRow(p: CardProps & { n: number; selected: boolean }) {
  const { b, readOnly } = p
  const [over, setOver] = useState(false)
  const words = ruleWords(b)
  const problems = problemsOf(b)
  const style = blockStyle(b)
  return (
    <div
      className={`fx-rule${p.selected ? ' sel' : ''}${b.disabled ? ' off' : ''}${over ? ' over' : ''}`}
      id={`rule-${b.id}`}
      {...dropTarget(readOnly, setOver, (from, v) => from !== b.id && p.onDropBase(from, v))}
    >
      <div className="fx-line">
        <button type="button" className="fx-pick" aria-expanded={p.selected} title={b.comment || undefined} onClick={p.onToggle}>
          <span className="fx-n">{p.n}</span>
          <span className="fx-label">
            <ItemLabel style={style} text={blockLabel(b)} hidden={b.vis === 'Hide'} beam={false} />
          </span>
          <span className="fx-words">
            {words.main}
            {words.area && <small>{words.area}</small>}
          </span>
          {problems.length > 0 && <span className="rule-tag bad" title={problems.join('\n')}>{problems[0]}</span>}
          {b.disabled && <span className="rule-tag off">switched off</span>}
          {b.cont && <span className="rule-tag" title="Later rules can still change the item">adds to later rules</span>}
          <EffectSquares style={style} />
        </button>
        <VisSwitch b={b} disabled={readOnly} onChange={(vis) => p.onChange(touch(b, { vis }))} />
      </div>
      {p.selected && <RuleTools {...p} />}
    </div>
  )
}

/** What a selected rule or tier can do, by name, and its conditions when asked for. */
export function RuleTools(p: CardProps & { tier?: boolean; empty?: boolean }) {
  const { b, readOnly } = p
  return (
    <>
      <div className="fx-tools">
        <button className={`btn tiny${p.open ? ' active' : ''}`} onClick={p.onConditions}>{p.open ? 'Close conditions' : 'Conditions'}</button>
        {!readOnly && (
          <>
            {!p.tier && <button className="btn tiny" disabled={!p.canUp} onClick={() => p.onMove(-1)}>Move up</button>}
            {!p.tier && <button className="btn tiny" disabled={!p.canDown} onClick={() => p.onMove(1)}>Move down</button>}
            {!p.tier && <button className="btn tiny" onClick={p.onDuplicate}>Copy</button>}
            {/* a tier with no items comes on by itself with its first one; before that it would catch everything */}
            {!p.empty && (
              <button className="btn tiny" title={b.disabled ? undefined : 'The rule stays in the file as a comment'} onClick={() => p.onChange(touch(b, { disabled: !b.disabled }))}>
                {b.disabled ? 'Switch on' : 'Switch off'}
              </button>
            )}
            <button className="btn tiny danger" onClick={p.onDelete}>Delete</button>
          </>
        )}
      </div>
      {p.open && <RuleBody {...p} />}
    </>
  )
}

function BaseChips({ b, line, readOnly, limit, onChange }: { b: FBlock; line: FLine; readOnly: boolean; limit?: number; onChange: (b: FBlock) => void }) {
  const [all, setAll] = useState(false)
  const shown = all || !limit ? line.values : line.values.slice(0, limit)
  const remove = (v: string) => onChange(touch(b, { conds: b.conds.map((c) => (c === line ? { ...makeLine(c.key, c.op, c.values.filter((x) => x !== v), c.count) } : c)) }))
  return (
    <span className="base-chips">
      {shown.map((v) => (
        <span
          key={v}
          className="base-chip"
          draggable={!readOnly}
          title={readOnly ? v : 'Drag onto another rule to move it there'}
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => {
            e.dataTransfer.setData(BASE_DRAG, JSON.stringify({ from: b.id, value: v }))
            e.dataTransfer.effectAllowed = 'move'
          }}
        >
          {v}
          {!readOnly && (
            <button onClick={() => remove(v)} title="Remove">
              ×
            </button>
          )}
        </span>
      ))}
      {limit && line.values.length > limit && (
        <button
          className="link-btn"
          onClick={(e) => {
            e.stopPropagation()
            setAll((a) => !a)
          }}
        >
          {all ? 'fewer' : `+${line.values.length - limit} more`}
        </button>
      )}
    </span>
  )
}

function RuleBody(p: CardProps) {
  const { b, readOnly } = p
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const set = (nb: FBlock) => !readOnly && p.onChange(nb)
  const setCond = (i: number, l: FLine | null) => {
    const conds = [...b.conds]
    if (l) conds[i] = l
    else conds.splice(i, 1)
    set(touch(b, { conds }))
  }

  return (
    <div className="rule-body">
      <fieldset disabled={readOnly}>
        <div className="rule-col">
          <h4>When the item matches</h4>
          <label className="rule-field">
            <span>Note</span>
            <input className="input" value={b.comment} placeholder="Comment shown after Show/Hide" onChange={(e) => set(touch(b, { comment: e.target.value }))} />
          </label>
          {b.conds.map((c, i) => (
            <CondRow key={i} b={b} c={c} onChange={(l) => setCond(i, l)} />
          ))}
          <div className="add-cond">
            <GameSelect
              value=""
              placeholder="+ Add condition…"
              groups={flat(CONDITIONS.filter((k) => !b.conds.some((c) => c.key === k) || STRING_CONDS.has(k)))}
              onChange={(k) => {
                const l = BOOL_CONDS.has(k) ? makeLine(k, '', ['True']) : k === 'Rarity' ? makeLine(k, '<=', ['Rare']) : STRING_CONDS.has(k) ? makeLine(k, k === 'BaseType' || k === 'Class' ? '==' : '', []) : makeLine(k, '>=', ['1'])
                set(touch(b, { conds: [...b.conds, l] }))
              }}
            />
          </div>
          <label className="check">
            <input type="checkbox" checked={b.cont} onChange={(e) => set(touch(b, { cont: e.target.checked }))} /> Continue: let later rules add to this style
          </label>
        </div>
      </fieldset>

      <div className="rule-raw">
        {text == null ? (
          <button className="btn tiny" onClick={() => setText(blockLines(b).map((l) => l.replace(/\r$/, '')).join('\n'))}>
            {readOnly ? 'View as text' : 'Edit as text'}
          </button>
        ) : (
          <>
            <textarea className="input mono" rows={Math.min(18, text.split('\n').length + 1)} value={text} readOnly={readOnly} spellCheck={false} onChange={(e) => setText(e.target.value)} />
            {err && <div className="bad small">{err}</div>}
            <div className="row">
              {!readOnly && (
                <button
                  className="btn tiny primary"
                  onClick={() => {
                    try {
                      p.onChange(reparseBlock(b, text))
                      setText(null)
                      setErr(null)
                    } catch (e) {
                      setErr((e as Error).message)
                    }
                  }}
                >
                  Apply
                </button>
              )}
              <button className="btn tiny" onClick={() => (setText(null), setErr(null))}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function CondRow({ b, c, onChange }: { b: FBlock; c: FLine; onChange: (l: FLine | null) => void }) {
  const [add, setAdd] = useState('')
  const isStr = STRING_CONDS.has(c.key)
  const remake = (patch: Partial<FLine>) => {
    const n = { ...c, ...patch }
    onChange(makeLine(n.key, n.op, n.values, n.count))
  }
  const addValue = (text = add) => {
    const v = text.trim().replace(/^"|"$/g, '')
    if (v && !c.values.includes(v)) remake({ values: [...c.values, v] })
    setAdd('')
  }

  return (
    <div className="cond-row">
      <span className="cond-key">{c.key}</span>
      {BOOL_CONDS.has(c.key) ? (
        <span className="cond-op yes"><GameSelect value={c.values[0] ?? 'True'} placeholder="" groups={flat(['True', 'False'])} onChange={(v) => remake({ values: [v] })} /></span>
      ) : isStr ? (
        <>
          {c.count != null ? (
            <span className="cond-count">
              <span className="cond-op"><GameSelect value={c.op} placeholder="" groups={flat(['>=', '==', '<=', '>', '<'])} onChange={(v) => remake({ op: v })} /></span>
              <input className="input num" type="number" min={0} value={c.count} onChange={(e) => remake({ count: Number(e.target.value) })} />
              <span className="muted small">of</span>
            </span>
          ) : (
            <span className="cond-op wide"><GameSelect value={c.op === '!' ? '!=' : c.op === '=' ? '' : c.op} placeholder="" groups={flat(STR_OPS)} onChange={(v) => remake({ op: v })} /></span>
          )}
          <div className="cond-values">
            {c.key === 'BaseType' ? (
              <BaseChips b={b} line={c} readOnly={false} onChange={(nb) => onChange(nb.conds.find((x) => x.key === 'BaseType' && !b.conds.includes(x)) ?? null)} />
            ) : (
              c.values.map((v) => (
                <span key={v} className="base-chip">
                  {v}
                  <button onClick={() => remake({ values: c.values.filter((x) => x !== v) })}>×</button>
                </span>
              ))
            )}
            <NameInput
              className="input add-value"
              from={c.key === 'BaseType' ? 'bases' : c.key === 'Class' ? 'classes' : undefined}
              placeholder={c.key === 'BaseType' ? 'Add a base type…' : c.key === 'Class' ? 'Add a class…' : 'Add…'}
              value={add}
              onChange={setAdd}
              onPick={addValue}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addValue()
                }
              }}
              onBlur={() => add && addValue()}
            />
          </div>
        </>
      ) : c.key === 'Rarity' ? (
        <>
          <span className="cond-op"><GameSelect value={c.op || '='} placeholder="" groups={flat(NUM_OPS)} onChange={(v) => remake({ op: v === '=' ? '' : v })} /></span>
          <div className="cond-values">
            {RARITIES.map((r) => (
              <label key={r} className={`rar-pick rar-${r}`}>
                <input
                  type="checkbox"
                  checked={c.values.includes(r)}
                  onChange={(e) => {
                    const on = e.target.checked
                    // With < > only one rarity makes sense; replace it.
                    const multi = !c.op || c.op === '=' || c.op === '==' || c.op === '!=' || c.op === '!'
                    remake({ values: on ? (multi ? RARITIES.filter((x) => x === r || c.values.includes(x)) : [r]) : c.values.filter((x) => x !== r) })
                  }}
                />
                {r}
              </label>
            ))}
          </div>
        </>
      ) : (
        <>
          <span className="cond-op"><GameSelect value={c.op || '='} placeholder="" groups={flat(NUM_OPS)} onChange={(v) => remake({ op: v === '=' ? '' : v })} /></span>
          <input className="input num wide" value={c.values.join(' ')} placeholder="e.g. 65" onChange={(e) => remake({ values: e.target.value.split(/\s+/).filter(Boolean) })} />
        </>
      )}
      <button className="cond-x" title="Remove condition" onClick={() => onChange(null)}>
        ×
      </button>
    </div>
  )
}
