// Game text with its keyword links: "[Poison|Poisoned]" shows "Poisoned" and opens the game's own
// explanation of Poison. The explanations link to more of them.
import type { MouseEvent, ReactNode } from 'react'
import raw from './keywords.json'

const WORDS = raw as unknown as Record<string, [string, string]>
const byName = new Map<string, string>()
for (const [id, [term]] of Object.entries(WORDS)) byName.set(term.toLowerCase(), id)
for (const id of Object.keys(WORDS)) byName.set(id.toLowerCase(), id)
export const wordOf = (id: string): [string, string] | undefined => WORDS[id]

const LINK = /\[([^\]|]+)(?:\|([^\]]+))?\]/g
/** The text as read, without links or markup. */
export const plain = (t: string): string => t.replace(LINK, (_, id: string, shown?: string) => shown ?? id).replace(/<[^<>{}]+>\{([^{}]*)\}/g, '$1')

export default function KeyText({ text, onWord }: { text: string; onWord: (id: string, e: MouseEvent<HTMLElement>) => void }) {
  const t = text.replace(/<[^<>{}]+>\{([^{}]*)\}/g, '$1')
  const out: ReactNode[] = []
  let at = 0
  for (const m of t.matchAll(LINK)) {
    out.push(t.slice(at, m.index))
    at = m.index + m[0].length
    const id = byName.get(m[1].toLowerCase())
    const shown = m[2] ?? m[1]
    out.push(id ? <button key={m.index} className="sb-word" onClick={(e) => onWord(id, e)}>{shown}</button> : shown)
  }
  out.push(t.slice(at))
  return <>{out}</>
}
