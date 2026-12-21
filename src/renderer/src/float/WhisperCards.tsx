// Cards at the top of the screen for incoming trade whispers. Buttons copy a chat line;
// press Enter in game, Ctrl+V, Enter to send it (the app never types into the game).
import { useEffect, useState } from 'react'
import { useFit } from './useFit'
import { replies } from './whisperReplies'
import type { TradeWhisper } from '../../../shared/types'

export default function WhisperCards() {
  const [list, setList] = useState<TradeWhisper[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const ref = useFit<HTMLDivElement>([list, copied])

  useEffect(
    () =>
      window.poe.on('game:whisper', (p) => {
        const w = p as TradeWhisper
        if (w.dir === 'from' && w.buy) setList((l) => [w, ...l.filter((x) => x.id !== w.id)].slice(0, 4))
      }),
    []
  )

  const dismiss = (id: string) => {
    setList((l) => l.filter((w) => w.id !== id))
    window.poe.game.dismissWhisper(id)
  }
  const copy = async (key: string, text: string) => {
    await window.poe.game.copy(text)
    setCopied(key)
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
  }

  return (
    <div ref={ref} className="whisper-stack">
      {list.map((w) => (
        <div key={w.id} className="float-card wc">
          <div className="wc-head">
            <span className="wc-who">{w.who}</span>
            <span className="muted small"> wants to buy</span>
            <button className="close-x small" title="Dismiss" onClick={() => dismiss(w.id)}>
              ×
            </button>
          </div>
          <div className="wc-item">
            {w.buy!.item} <span className="wc-price">for {w.buy!.price}</span>
          </div>
          {w.buy!.tab !== undefined && (
            <div className="muted small">
              Tab “{w.buy!.tab}” · column {w.buy!.left}, row {w.buy!.top}
            </div>
          )}
          <div className="row wrap wc-actions">
            {replies(w).map((r) => (
              <button key={r.label} className="btn tiny" title={`${r.title}: copies “${r.text}”`} onClick={() => copy(w.id + r.label, r.text)}>
                {copied === w.id + r.label ? 'Copied' : r.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
