// One filter rule ("block"): a collapsed summary with its label, and when opened, editors for
// every condition and style action. Base type chips can be dragged onto other rules.
import { useState, type DragEvent } from 'react'
import {
  BOOL_CONDS,
  CONDITIONS,
  MINIMAP_COLOURS,
  MINIMAP_SHAPES,
  RARITIES,
  STRING_CONDS,
  blockLabel,
  blockLines,
  blockStyle,
  getAction,
  makeLine,
  reparseBlock,
  setAction,
  touch,
  type FBlock,
  type FLine,
  type Visibility
} from '../../../shared/filterModel'
import { ItemLabel, NAMED } from './Label'
import { PlayButton, useSounds } from './sound'
import { Slider } from '../components/Slider'

export const BASE_DRAG = 'application/x-filter-base'

export interface CardProps {
  b: FBlock
  open: boolean
  readOnly: boolean
  matched?: 'final' | 'continue'
  canUp: boolean
  canDown: boolean
  onToggle: () => void
  onChange: (b: FBlock) => void
  onMove: (dir: -1 | 1) => void
  onDuplicate: () => void
  onDelete: () => void
  onDropBase: (fromId: number, value: string) => void
}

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

export function condSummary(c: FLine): string {
  const op = c.op && c.op !== '=' ? (STRING_CONDS.has(c.key) ? (c.op === '==' ? '' : c.op === '!=' || c.op === '!' ? 'not ' : c.op + ' ') : c.op + ' ') : ''
  const count = c.count != null ? `${c.op}${c.count} of ` : ''
  const vals = c.values.length > 4 ? `${c.values.slice(0, 4).join(', ')} +${c.values.length - 4}` : c.values.join(', ')
  return `${c.key} ${count || op}${vals}`.trim()
}

export default function RuleCard(p: CardProps) {
  const { b, readOnly } = p
  const [over, setOver] = useState(false)
  const style = blockStyle(b)
  const bases = b.conds.find((c) => c.key === 'BaseType')
  const others = b.conds.filter((c) => c !== bases)
  const problems = problemsOf(b)

  const drop = {
    onDragOver: (e: DragEvent) => {
      if (readOnly || !e.dataTransfer.types.includes(BASE_DRAG)) return
      e.preventDefault()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      setOver(false)
      const raw = e.dataTransfer.getData(BASE_DRAG)
      if (!raw) return
      e.preventDefault()
      const { from, value } = JSON.parse(raw) as { from: number; value: string }
      if (from !== b.id) p.onDropBase(from, value)
    }
  }

  return (
    <div className={`rule ${p.open ? 'open' : ''} ${b.disabled ? 'off' : ''} ${p.matched ? 'matched ' + p.matched : ''} ${over ? 'over' : ''}`} id={`rule-${b.id}`} {...drop}>
      <div className="rule-head" onClick={p.onToggle}>
        <span className="caret">{p.open ? '▾' : '▸'}</span>
        <div className="vis-seg" onClick={(e) => e.stopPropagation()}>
          {(['Show', 'Minimal', 'Hide'] as Visibility[]).map((v) => (
            <button key={v} className={b.vis === v ? 'on' : ''} disabled={readOnly} title={v === 'Minimal' ? 'Show a small label' : v} onClick={() => p.onChange(touch(b, { vis: v }))}>
              {v === 'Minimal' ? 'Min' : v}
            </button>
          ))}
        </div>
        <ItemLabel style={style} text={blockLabel(b)} hidden={b.vis === 'Hide'} beam={false} />
        {b.tier && <span className="rule-tag" title={`NeverSink type ${b.type}, tier ${b.tier}`}>{b.tier}</span>}
        {b.disabled && <span className="rule-tag off">switched off</span>}
        {b.cont && <span className="rule-tag" title="Later rules can still change this item's style">continue</span>}
        {problems.length > 0 && <span className="rule-tag bad" title={problems.join('\n')}>⚠ {problems[0]}</span>}
        {p.matched && <span className="rule-tag hit">{p.matched === 'final' ? 'matches item' : 'styles item'}</span>}
        <span className="grow" />
        {!readOnly && (
          <div className="rule-tools" onClick={(e) => e.stopPropagation()}>
            <button title="Move up" disabled={!p.canUp} onClick={() => p.onMove(-1)}>▲</button>
            <button title="Move down" disabled={!p.canDown} onClick={() => p.onMove(1)}>▼</button>
            <button title="Duplicate" onClick={p.onDuplicate}>⧉</button>
            <button title={b.disabled ? 'Switch this rule back on' : 'Switch this rule off (kept as a comment)'} onClick={() => p.onChange(touch(b, { disabled: !b.disabled }))}>
              {b.disabled ? '◉' : '○'}
            </button>
            <button className="danger" title="Delete rule" onClick={p.onDelete}>✕</button>
          </div>
        )}
      </div>

      {!p.open && (
        <div className="rule-sum">
          {others.map((c, i) => (
            <span key={i} className="cond-chip">{condSummary(c)}</span>
          ))}
          {bases && <BaseChips b={b} line={bases} readOnly={readOnly} limit={16} onChange={p.onChange} />}
          {!b.conds.length && <span className="muted small">Every item that reaches this rule</span>}
        </div>
      )}

      {p.open && <RuleBody {...p} />}
    </div>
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
          <select
            className="input add-cond"
            value=""
            onChange={(e) => {
              const k = e.target.value
              if (!k) return
              const l = BOOL_CONDS.has(k) ? makeLine(k, '', ['True']) : k === 'Rarity' ? makeLine(k, '<=', ['Rare']) : STRING_CONDS.has(k) ? makeLine(k, k === 'BaseType' || k === 'Class' ? '==' : '', []) : makeLine(k, '>=', ['1'])
              set(touch(b, { conds: [...b.conds, l] }))
            }}
          >
            <option value="">+ Add condition…</option>
            {CONDITIONS.filter((k) => !b.conds.some((c) => c.key === k) || STRING_CONDS.has(k)).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={b.cont} onChange={(e) => set(touch(b, { cont: e.target.checked }))} /> Continue: let later rules add to this style
          </label>
        </div>

        <div className="rule-col">
          <h4>Show it like this</h4>
          <StyleEditor b={b} onChange={set} />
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
  const list = c.key === 'BaseType' ? 'fb-bases' : c.key === 'Class' ? 'fb-classes' : undefined
  const addValue = () => {
    const v = add.trim().replace(/^"|"$/g, '')
    if (v && !c.values.includes(v)) remake({ values: [...c.values, v] })
    setAdd('')
  }

  return (
    <div className="cond-row">
      <span className="cond-key">{c.key}</span>
      {BOOL_CONDS.has(c.key) ? (
        <select className="input" value={c.values[0] ?? 'True'} onChange={(e) => remake({ values: [e.target.value] })}>
          <option>True</option>
          <option>False</option>
        </select>
      ) : isStr ? (
        <>
          {c.count != null ? (
            <span className="cond-count">
              <select className="input" value={c.op} onChange={(e) => remake({ op: e.target.value })}>
                {['>=', '==', '<=', '>', '<'].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <input className="input num" type="number" min={0} value={c.count} onChange={(e) => remake({ count: Number(e.target.value) })} />
              <span className="muted small">of</span>
            </span>
          ) : (
            <select className="input" value={c.op === '!' ? '!=' : c.op === '=' ? '' : c.op} onChange={(e) => remake({ op: e.target.value })}>
              {STR_OPS.map(([o, label]) => (
                <option key={o} value={o}>
                  {label}
                </option>
              ))}
            </select>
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
            <input
              className="input add-value"
              list={list}
              placeholder={c.key === 'BaseType' ? 'Add a base type…' : c.key === 'Class' ? 'Add a class…' : 'Add…'}
              value={add}
              onChange={(e) => setAdd(e.target.value)}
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
          <select className="input" value={c.op || '='} onChange={(e) => remake({ op: e.target.value === '=' ? '' : e.target.value })}>
            {NUM_OPS.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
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
          <select className="input" value={c.op || '='} onChange={(e) => remake({ op: e.target.value === '=' ? '' : e.target.value })}>
            {NUM_OPS.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <input className="input num wide" value={c.values.join(' ')} placeholder="e.g. 65" onChange={(e) => remake({ values: e.target.value.split(/\s+/).filter(Boolean) })} />
        </>
      )}
      <button className="cond-x" title="Remove condition" onClick={() => onChange(null)}>
        ×
      </button>
    </div>
  )
}

const hex = (c: number[]) => '#' + c.slice(0, 3).map((x) => Math.max(0, Math.min(255, x | 0)).toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

function ColourRow({ b, k, label, onChange, def }: { b: FBlock; k: string; label: string; onChange: (b: FBlock) => void; def: number[] }) {
  const a = getAction(b, k)
  const v = a ? a.values.map(Number) : def
  const alpha = v[3] ?? 255
  return (
    <div className="style-row">
      <label className="check">
        <input type="checkbox" checked={Boolean(a)} onChange={(e) => onChange(setAction(b, k, e.target.checked ? def.map(String) : null))} />
        {label}
      </label>
      <input type="color" disabled={!a} value={hex(v)} onChange={(e) => onChange(setAction(b, k, [...fromHex(e.target.value), alpha].map(String)))} />
      <Slider
        min={0}
        max={255}
        disabled={!a}
        value={alpha}
        title={`Opacity ${Math.round((alpha / 255) * 100)}%`}
        onChange={(n) => onChange(setAction(b, k, [...v.slice(0, 3), n].map(String)))}
      />
      <span className="muted small mono">{a ? a.values.join(' ') : 'game default'}</span>
    </div>
  )
}

function StyleEditor({ b, onChange }: { b: FBlock; onChange: (b: FBlock) => void }) {
  const size = getAction(b, 'SetFontSize')
  const icon = getAction(b, 'MinimapIcon')
  const beam = getAction(b, 'PlayEffect')
  const sound = getAction(b, 'PlayAlertSound') ?? getAction(b, 'PlayAlertSoundPositional')
  const custom = getAction(b, 'CustomAlertSound') ?? getAction(b, 'CustomAlertSoundOptional')
  const dropSound = getAction(b, 'DisableDropSound') ? 'off' : getAction(b, 'EnableDropSound') ? 'on' : ''
  const sizeV = Number(size?.values[0] ?? 32)
  const iv = icon?.values ?? ['0', 'White', 'Circle']
  const bv = beam?.values ?? ['White']

  return (
    <div className="style-ed">
      <ColourRow b={b} k="SetTextColor" label="Text" def={[255, 255, 255, 255]} onChange={onChange} />
      <ColourRow b={b} k="SetBorderColor" label="Border" def={[255, 255, 255, 255]} onChange={onChange} />
      <ColourRow b={b} k="SetBackgroundColor" label="Background" def={[0, 0, 0, 220]} onChange={onChange} />

      <div className="style-row">
        <label className="check">
          <input type="checkbox" checked={Boolean(size)} onChange={(e) => onChange(setAction(b, 'SetFontSize', e.target.checked ? ['36'] : null))} />
          Font size
        </label>
        <Slider min={1} max={45} disabled={!size} value={sizeV} onChange={(n) => onChange(setAction(b, 'SetFontSize', [String(n)]))} />
        <span className="mono small">{size ? sizeV : '32 (default)'}</span>
      </div>

      <div className="style-row">
        <label className="check">
          <input type="checkbox" checked={Boolean(icon)} onChange={(e) => onChange(setAction(b, 'MinimapIcon', e.target.checked ? ['1', 'White', 'Circle'] : null))} />
          Minimap icon
        </label>
        <select className="input" disabled={!icon} value={iv[0]} onChange={(e) => onChange(setAction(b, 'MinimapIcon', [e.target.value, iv[1], iv[2]]))}>
          <option value="0">Large</option>
          <option value="1">Medium</option>
          <option value="2">Small</option>
        </select>
        <select className="input" disabled={!icon} value={iv[1]} onChange={(e) => onChange(setAction(b, 'MinimapIcon', [iv[0], e.target.value, iv[2]]))}>
          {MINIMAP_COLOURS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="input" disabled={!icon} value={iv[2]} onChange={(e) => onChange(setAction(b, 'MinimapIcon', [iv[0], iv[1], e.target.value]))}>
          {MINIMAP_SHAPES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>

      <div className="style-row">
        <label className="check">
          <input type="checkbox" checked={Boolean(beam)} onChange={(e) => onChange(setAction(b, 'PlayEffect', e.target.checked ? ['White'] : null))} />
          Light beam
        </label>
        <select className="input" disabled={!beam} value={bv[0]} onChange={(e) => onChange(setAction(b, 'PlayEffect', [e.target.value, ...(bv[1] === 'Temp' ? ['Temp'] : [])]))}>
          {MINIMAP_COLOURS.map((c) => (
            <option key={c} style={{ color: NAMED[c] }}>
              {c}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" disabled={!beam} checked={bv[1] === 'Temp'} onChange={(e) => onChange(setAction(b, 'PlayEffect', [bv[0], ...(e.target.checked ? ['Temp'] : [])]))} />
          only while dropping
        </label>
      </div>

      <div className="style-row">
        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(sound)}
            onChange={(e) => {
              let nb = setAction(b, 'PlayAlertSoundPositional', null)
              nb = setAction(nb, 'PlayAlertSound', e.target.checked ? ['1', '200'] : null)
              onChange(nb)
            }}
          />
          Alert sound
        </label>
        <select className="input" disabled={!sound} value={sound?.values[0] ?? '1'} onChange={(e) => onChange(setAction(b, sound!.key, [e.target.value, sound!.values[1] ?? '200']))}>
          {Array.from({ length: 16 }, (_, i) => String(i + 1)).map((n) => (
            <option key={n} value={n}>
              Sound {n}
            </option>
          ))}
        </select>
        <Slider
          min={0}
          max={300}
          disabled={!sound}
          value={Number(sound?.values[1] ?? 200)}
          title="Volume"
          onChange={(n) => onChange(setAction(b, sound!.key, [sound!.values[0] ?? '1', String(n)]))}
        />
        <span className="mono small">{sound ? `vol ${sound.values[1] ?? 200}` : ''}</span>
        <PlayButton builtIn={Number(sound?.values[0] ?? 1)} vol={Number(sound?.values[1] ?? 200)} disabled={!sound} />
      </div>

      <CustomSoundRow b={b} custom={custom} onChange={onChange} />

      <div className="style-row">
        <span className="style-label">Drop sound</span>
        <select
          className="input"
          value={dropSound}
          onChange={(e) => {
            let nb = setAction(b, 'DisableDropSound', e.target.value === 'off' ? [] : null)
            nb = setAction(nb, 'EnableDropSound', e.target.value === 'on' ? [] : null)
            onChange(nb)
          }}
        >
          <option value="">Game default</option>
          <option value="off">Off</option>
          <option value="on">On</option>
        </select>
      </div>
    </div>
  )
}

/** Custom sound: pick one of the audio files in the filter folder (or type a name), with preview. */
const OTHER = '__other__'
const norm = (s: string) => s.replace(/\\/g, '/').toLowerCase()

function CustomSoundRow({ b, custom, onChange }: { b: FBlock; custom?: FLine; onChange: (b: FBlock) => void }) {
  const files = useSounds()
  const name = custom?.values[0] ?? ''
  const vol = Number(custom?.values[1] ?? 300)
  const match = files.find((f) => norm(f) === norm(name))
  const [typing, setTyping] = useState(false)
  const set = (n: string, v = vol) => onChange(setAction(b, custom!.key, [n, String(v)]))
  return (
    <div className="style-row">
      <label className="check">
        <input type="checkbox" checked={Boolean(custom)} onChange={(e) => onChange(setAction(b, 'CustomAlertSound', e.target.checked ? [files[0] ?? 'sound.mp3', '300'] : null))} />
        Custom sound
      </label>
      {custom && (typing || (!match && name)) ? (
        <input className="input" autoFocus={typing} value={name} placeholder="file.mp3 in the filter folder" onChange={(e) => set(e.target.value)} onBlur={() => setTyping(false)} />
      ) : (
        <select className="input sound-pick" disabled={!custom} value={match ?? ''} onChange={(e) => (e.target.value === OTHER ? setTyping(true) : set(e.target.value))}>
          {!files.length && <option value="">No mp3, wav or ogg files in the filter folder</option>}
          {files.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
          <option value={OTHER}>Other (type a name)…</option>
        </select>
      )}
      <Slider min={0} max={300} disabled={!custom} value={vol} title="Volume" onChange={(n) => set(name, n)} />
      <span className="mono small">{custom ? `vol ${vol}` : ''}</span>
      <PlayButton file={name} vol={vol} disabled={!custom || !name} />
    </div>
  )
}
