// How a rule makes its items look: colours, size, sound, beam and map icon. The same panel serves an
// item clicked in the loot scene, a tier, and a single rule.
import { useMemo, useState } from 'react'
import { MINIMAP_COLOURS, MINIMAP_SHAPES, blockStyle, getAction, setAction, setLook, touch, type FBlock } from '../../../shared/filterModel'
import GameSelect from '../components/GameSelect'
import { Slider } from '../components/Slider'
import { rgbaCss } from './Label'
import { VisSwitch } from './RuleCard'
import { PlayButton, useSounds } from './sound'

/** A change to a rule. The key names what is being changed, so a drag along a slider undoes in one go. */
export type Change = (fn: (b: FBlock) => FBlock, key: string) => void

const COLOURS = [
  ['SetTextColor', 'Text', [255, 255, 255, 255]],
  ['SetBackgroundColor', 'Background', [0, 0, 0, 220]],
  ['SetBorderColor', 'Border', [255, 255, 255, 255]]
] as const
const hex = (c: number[]): string => '#' + c.slice(0, 3).map((x) => Math.max(0, Math.min(255, x | 0)).toString(16).padStart(2, '0')).join('')
const fromHex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
/** See-through colours are shown over black, as the ground is. */
const swatch = (c: number[]): string => `linear-gradient(${rgbaCss(c)}, ${rgbaCss(c)}), #14110c`
const OTHER = '__other__'
const norm = (s: string): string => s.replace(/\\/g, '/').toLowerCase()
const opts = (l: readonly string[]) => [{ label: '', options: l.map((v) => ({ value: v, label: v === 'UpsideDownHouse' ? 'Upside-down house' : v })) }]

/** The filter's own favourite colours for each part of a label, most used first. */
export function usePalette(blocks: FBlock[]): Record<string, string[]> {
  return useMemo(() => {
    const out: Record<string, string[]> = {}
    for (const [k] of COLOURS) {
      const n = new Map<string, number>()
      for (const b of blocks) {
        const v = b.disabled ? undefined : getAction(b, k)?.values.join(' ')
        if (v) n.set(v, (n.get(v) ?? 0) + 1)
      }
      out[k] = [...n].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([v]) => v)
    }
    return out
    // the palette stays put while colours are being tried out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks.length])
}

export default function StylePanel({ b, readOnly, palette, onChange }: { b: FBlock; readOnly: boolean; palette: Record<string, string[]>; onChange: Change }) {
  const [more, setMore] = useState(false)
  const [typing, setTyping] = useState(false)
  const files = useSounds()
  const set = (key: string, values: string[] | null) => onChange((x) => setAction(x, key, values), key)
  const size = getAction(b, 'SetFontSize')
  const icon = getAction(b, 'MinimapIcon')
  const iv = icon && icon.values[0] !== '-1' ? icon.values : null
  const beam = getAction(b, 'PlayEffect')
  const bv = beam && beam.values[0] !== 'None' ? beam.values : null
  const sound = getAction(b, 'PlayAlertSound') ?? getAction(b, 'PlayAlertSoundPositional')
  const custom = getAction(b, 'CustomAlertSound') ?? getAction(b, 'CustomAlertSoundOptional')
  const playing = custom ?? (sound && sound.values[0] !== 'None' ? sound : undefined)
  const vol = Number(playing?.values[1] ?? (custom ? 300 : 200))
  const drop = getAction(b, 'DisableDropSound') ? 'off' : getAction(b, 'EnableDropSound') ? 'on' : ''
  const file = custom ? (files.find((f) => norm(f) === norm(custom.values[0] ?? '')) ?? custom.values[0] ?? '') : ''

  function pickSound(v: string) {
    if (v === OTHER) setTyping(true)
    onChange((x) => {
      const was = getAction(x, 'CustomAlertSound') ?? getAction(x, 'CustomAlertSoundOptional')
      const game = getAction(x, 'PlayAlertSound') ?? getAction(x, 'PlayAlertSoundPositional')
      if (v && !/^\d+$/.test(v)) {
        const name = v === OTHER ? (was?.values[0] ?? 'sound.mp3') : v
        // a game sound kept beside a custom one is its stand-in when the file is missing
        const clean = was ? x : setAction(setAction(x, 'PlayAlertSound', null), 'PlayAlertSoundPositional', null)
        return setAction(clean, was?.key ?? 'CustomAlertSound', [name, was?.values[1] ?? '300'])
      }
      const quiet = setAction(setAction(x, 'CustomAlertSound', null), 'CustomAlertSoundOptional', null)
      if (!v) return setAction(setAction(quiet, 'PlayAlertSound', null), 'PlayAlertSoundPositional', null)
      return setAction(quiet, game?.key ?? 'PlayAlertSound', [v, game?.values[1] ?? '200', ...(game?.values.slice(2) ?? [])])
    }, 'sound')
  }

  return (
    <div className="sp">
      <VisSwitch b={b} disabled={readOnly} onChange={(v) => onChange((x) => setLook(x, v), 'vis')} />

      {COLOURS.map(([key, label, def]) => {
        const a = getAction(b, key)
        const now = a?.values.join(' ')
        const v = a ? a.values.map(Number) : [...def]
        return (
          <div className="sp-row" key={key}>
            <span>{label}</span>
            <fieldset className="sp-colours" disabled={readOnly}>
              <button type="button" className={`sp-none${a ? '' : ' on'}`} title="The game's own colour" onClick={() => a && set(key, null)} />
              {palette[key].map((c) => (
                <button key={c} type="button" className={c === now ? 'on' : ''} style={{ background: swatch(c.split(' ').map(Number)) }} title={`Used elsewhere in this filter: ${c}`} onClick={() => c !== now && set(key, c.split(' '))} />
              ))}
              <label className={`sp-own${a && !palette[key].includes(now!) ? ' on' : ''}`} style={{ background: a && !palette[key].includes(now!) ? swatch(v) : undefined }} title="Any colour">
                <input type="color" value={hex(v)} onChange={(e) => set(key, [...fromHex(e.target.value), v[3] ?? 255].map(String))} />
              </label>
            </fieldset>
            {more && (
              <>
                <span className="muted small">Opacity</span>
                <Slider min={0} max={255} disabled={readOnly || !a} value={v[3] ?? 255} title={`${Math.round(((v[3] ?? 255) / 255) * 100)}%`} onChange={(n) => set(key, [...v.slice(0, 3), n].map(String))} />
              </>
            )}
          </div>
        )
      })}

      <div className="sp-row">
        <span>Size</span>
        <span className="sp-with">
          <Slider min={12} max={45} disabled={readOnly} value={Number(size?.values[0] ?? 32)} onChange={(n) => set('SetFontSize', [String(n)])} />
          <span className="sp-num">{size?.values[0] ?? 32}</span>
        </span>
      </div>

      <div className="sp-row">
        <span>Sound</span>
        <span className="sp-with">
          {typing && custom ? (
            <input className="input" autoFocus value={custom.values[0] ?? ''} placeholder="file.mp3 in the filter folder" onChange={(e) => set(custom.key, [e.target.value, String(vol)])} onBlur={() => setTyping(false)} />
          ) : (
            <GameSelect
              value={custom ? file : (playing?.values[0] ?? '')}
              placeholder="None"
              empty="None"
              disabled={readOnly}
              groups={[
                { label: 'Game sounds', options: Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: `Sound ${i + 1}` })) },
                { label: 'Your files', options: [...(file && !files.includes(file) ? [{ value: file, label: file, note: 'not found' }] : []), ...files.map((f) => ({ value: f, label: f })), { value: OTHER, label: 'Type a name…' }] }
              ]}
              onChange={pickSound}
            />
          )}
          <PlayButton file={custom ? custom.values[0] : undefined} builtIn={custom ? undefined : Number(playing?.values[0] ?? 0) || undefined} vol={vol} disabled={!playing} />
        </span>
        {playing && (
          <>
            <span className="muted small">Volume</span>
            <Slider min={0} max={300} disabled={readOnly} value={vol} title={String(vol)} onChange={(n) => set(playing.key, [playing.values[0], String(n), ...playing.values.slice(2)])} />
          </>
        )}
      </div>

      <div className="sp-row">
        <span>Beam</span>
        <GameSelect value={bv?.[0] ?? ''} placeholder="None" empty="None" disabled={readOnly} groups={opts(MINIMAP_COLOURS)} onChange={(v) => set('PlayEffect', v ? [v, ...(bv?.[1] === 'Temp' ? ['Temp'] : [])] : null)} />
        {bv && (
          <>
            <span />
            <label className="check small">
              <input type="checkbox" disabled={readOnly} checked={bv[1] === 'Temp'} onChange={(e) => set('PlayEffect', [bv[0], ...(e.target.checked ? ['Temp'] : [])])} /> Only while it drops
            </label>
          </>
        )}
      </div>

      <div className="sp-row">
        <span>Map icon</span>
        <span className="sp-with">
          <GameSelect value={iv?.[1] ?? ''} title="Colour" placeholder="None" empty="None" disabled={readOnly} groups={opts(MINIMAP_COLOURS)} onChange={(v) => set('MinimapIcon', v ? [iv?.[0] ?? '1', v, iv?.[2] ?? 'Circle'] : null)} />
          {iv && <GameSelect value={iv[2] ?? 'Circle'} title="Shape" placeholder="Shape" disabled={readOnly} groups={opts(MINIMAP_SHAPES)} onChange={(v) => set('MinimapIcon', [iv[0], iv[1] ?? 'White', v])} />}
        </span>
        {iv && more && (
          <>
            <span className="muted small">Icon size</span>
            <GameSelect value={iv[0]} placeholder="Size" disabled={readOnly} groups={[{ label: '', options: [{ value: '0', label: 'Large' }, { value: '1', label: 'Medium' }, { value: '2', label: 'Small' }] }]} onChange={(v) => set('MinimapIcon', [v, iv[1], iv[2]])} />
          </>
        )}
      </div>

      {more && (
        <div className="sp-row">
          <span>Drop sound</span>
          <GameSelect
            value={drop}
            placeholder="The game's choice"
            empty="The game's choice"
            disabled={readOnly}
            groups={[{ label: '', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] }]}
            onChange={(v) => onChange((x) => setAction(setAction(x, 'DisableDropSound', v === 'off' ? [] : null), 'EnableDropSound', v === 'on' ? [] : null), 'drop')}
          />
        </div>
      )}
      <button type="button" className="btn tiny sp-more" onClick={() => setMore(!more)}>{more ? 'Fewer options' : 'More options'}</button>
    </div>
  )
}

/** Puts a rule's look back to how the file has it. */
export const resetLook = (b: FBlock, was: FBlock): FBlock => {
  const n = touch(b, { vis: was.vis, actions: was.actions })
  return JSON.stringify([n.conds, n.comment, n.cont, n.disabled]) === JSON.stringify([was.conds, was.comment, was.cont, was.disabled]) ? { ...was, lead: b.lead } : n
}
export const lookOf = (b: FBlock): string => JSON.stringify([b.vis, b.actions.map((a) => [a.key, a.values]), blockStyle(b)])
