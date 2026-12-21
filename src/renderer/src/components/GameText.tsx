// Renders the game's note markup, e.g. "<rgb(175, 96, 37)>{<b>{Heatshiver}}" or "<s>{small text}".
import type { CSSProperties, ReactNode } from 'react'

export default function GameText({ text }: { text: string }) {
  return <span className="game-text">{parse(text.replace(/\r\n?/g, '\n'), { i: 0 })}</span>
}

function parse(s: string, at: { i: number }, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  let plain = ''
  const flush = () => {
    if (plain) out.push(plain)
    plain = ''
  }
  while (at.i < s.length) {
    const ch = s[at.i]
    if (ch === '}' && depth > 0) {
      at.i++
      break
    }
    if (ch === '<') {
      const m = /^<([a-z]+(?:\([^)]*\))?)>\{/i.exec(s.slice(at.i))
      if (m) {
        flush()
        at.i += m[0].length
        const inner = parse(s, at, depth + 1)
        out.push(
          <span key={out.length} style={style(m[1])}>
            {inner}
          </span>
        )
        continue
      }
    }
    plain += ch
    at.i++
  }
  flush()
  return out
}

function style(tag: string): CSSProperties | undefined {
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i.exec(tag)
  if (rgb) return { color: `rgb(${rgb[1]}, ${rgb[2]}, ${rgb[3]})` }
  switch (tag.toLowerCase()) {
    case 'b':
      return { fontWeight: 600 }
    case 'i':
      return { fontStyle: 'italic' }
    case 's':
      return { fontSize: '0.92em', color: 'var(--muted)' }
    case 'l':
      return { fontSize: '1.08em' }
    default:
      return undefined // <m> and anything else: as is
  }
}
