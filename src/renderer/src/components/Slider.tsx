import type { CSSProperties } from 'react'

/** The game's options-menu slider: dark track, gold fill up to the value, diamond thumb. */
export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  title,
  className = '',
  onChange,
  onCommit
}: {
  value: number
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  title?: string
  className?: string
  onChange: (v: number) => void
  /** after the drag ends (mouse up / key up) */
  onCommit?: (v: number) => void
}) {
  const p = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  return (
    <div className={`slider${disabled ? ' off' : ''} ${className}`} style={{ '--p': p } as CSSProperties} title={title}>
      <div className="slider-track" />
      <div className="slider-fill" />
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
      />
    </div>
  )
}
