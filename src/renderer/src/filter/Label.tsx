// Draws an item label the way the game would: colours, border, font size, beam and minimap icon.
import type { CSSProperties } from 'react'
import type { LabelStyle } from '../../../shared/filterModel'

/** The game's named colours for beams and minimap icons. */
export const NAMED: Record<string, string> = {
  Red: '#ff3b30',
  Green: '#5bd45b',
  Blue: '#4a8cff',
  Brown: '#a8743f',
  White: '#f2f2f2',
  Yellow: '#ffe14a',
  Cyan: '#3ae0e0',
  Grey: '#9a9a9a',
  Orange: '#ff9a2e',
  Pink: '#ff7ad0',
  Purple: '#b46cff'
}

export const rgbaCss = (c?: number[]) => (c ? `rgba(${c[0] ?? 0}, ${c[1] ?? 0}, ${c[2] ?? 0}, ${((c[3] ?? 255) / 255).toFixed(3)})` : 'transparent')

/** Filter font sizes run 1-45 (default 32); map them to a readable pixel size. */
export const fontPx = (size: number) => Math.max(9, Math.round(size * 0.36 + 4))

const SHAPES: Record<string, string> = {
  Circle: 'M5 0.6a4.4 4.4 0 1 1 0 8.8a4.4 4.4 0 1 1 0-8.8z',
  Diamond: 'M5 0.3L9.7 5L5 9.7L0.3 5z',
  Hexagon: 'M2.6 0.8h4.8L9.8 5L7.4 9.2H2.6L0.2 5z',
  Square: 'M1 1h8v8H1z',
  Star: 'M5 0.3l1.4 3.1l3.3 0.3l-2.5 2.2l0.8 3.3L5 7.5L2 9.2l0.8-3.3L0.3 3.7l3.3-0.3z',
  Triangle: 'M5 0.6L9.6 9.1H0.4z',
  Cross: 'M3.6 0.5h2.8v3.1h3.1v2.8H6.4v3.1H3.6V6.4H0.5V3.6h3.1z',
  Moon: 'M6.6 0.6A4.4 4.4 0 1 0 9.4 6.6A3.5 3.5 0 1 1 6.6 0.6z',
  Raindrop: 'M5 0.3C6.8 3 8.4 4.8 8.4 6.4a3.4 3.4 0 0 1-6.8 0C1.6 4.8 3.2 3 5 0.3z',
  Kite: 'M5 0.3L8.6 3.6L5 9.7L1.4 3.6z',
  Pentagon: 'M5 0.4L9.6 3.8L7.8 9.3H2.2L0.4 3.8z',
  UpsideDownHouse: 'M0.8 0.8h8.4v4.6L5 9.4L0.8 5.4z'
}

export function MinimapIcon({ colour, shape, size = 0 }: { colour: string; shape: string; size?: number }) {
  const px = size === 0 ? 15 : size === 1 ? 12 : 9
  return (
    <svg className="mm-icon" viewBox="0 0 10 10" width={px} height={px} aria-label={`${colour} ${shape} minimap icon`}>
      <path d={SHAPES[shape] ?? SHAPES.Circle} fill={NAMED[colour] ?? '#fff'} stroke="#000" strokeWidth="0.6" />
    </svg>
  )
}

/** What a rule does besides the label, as the logbook's three squares: sound, beam and map icon. */
export function EffectSquares({ style }: { style: LabelStyle }) {
  const s = style.vis === 'Hide' ? { ...style, sound: undefined, beam: undefined, icon: undefined } : style
  const has = [s.sound && 'a sound', s.beam && `a ${s.beam.colour.toLowerCase()} beam`, s.icon && 'a map icon'].filter(Boolean)
  return (
    <span className="bk-squares" title={has.length ? `Has ${has.join(', ')}` : 'No sound, beam or map icon'}>
      <i className={s.sound ? '' : 'no'}>{s.sound && <NoteIcon />}</i>
      <i className={s.beam ? '' : 'no'}>{s.beam && <span className="bk-beam" style={{ ['--beam' as string]: NAMED[s.beam.colour] ?? '#fff' }} />}</i>
      <i className={s.icon ? '' : 'no'}>{s.icon && <MinimapIcon {...s.icon} size={0} />}</i>
    </span>
  )
}
const NoteIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
    <path d="M6.4 2.2v8.1a2.4 1.9 0 1 0 1.2 1.6V5.4l4.6-1.1v4.5a2.4 1.9 0 1 0 1.2 1.6V1z" fill="currentColor" />
  </svg>
)

export function ItemLabel({
  style,
  text,
  hidden,
  beam = true,
  selected,
  onClick,
  title
}: {
  style: LabelStyle
  text: string
  hidden?: boolean
  beam?: boolean
  selected?: boolean
  onClick?: () => void
  title?: string
}) {
  const minimal = style.vis === 'Minimal'
  const css: CSSProperties = {
    color: rgbaCss(style.text),
    // --under: what a see-through label lies on, where that isn't the dark ground (the book's pages)
    background: `linear-gradient(${rgbaCss(style.bg)}, ${rgbaCss(style.bg)}), var(--under, transparent)`,
    borderColor: style.border ? rgbaCss(style.border) : 'transparent',
    fontSize: fontPx(minimal ? Math.min(style.size, 24) : style.size)
  }
  return (
    <span className={`loot-label ${hidden ? 'is-hidden' : ''} ${minimal ? 'is-minimal' : ''} ${selected ? 'selected' : ''} ${onClick ? 'clickable' : ''}`} style={css} onClick={onClick} title={title}>
      {beam && style.beam && !hidden && <span className={`beam ${style.beam.temp ? 'temp' : ''}`} style={{ ['--beam' as string]: NAMED[style.beam.colour] ?? '#fff' }} />}
      {style.icon && !hidden && <MinimapIcon {...style.icon} />}
      <span className="loot-text">{text}</span>
    </span>
  )
}
