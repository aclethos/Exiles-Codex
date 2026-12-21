// The game's quest tracker look (titles in gold, a line fading out from a round badge, objectives
// with a small pointer), mirrored for the left side of the screen.
import type { ReactNode } from 'react'

export function TrackerItem({
  title,
  sub,
  lines = [],
  lit,
  dim,
  checked,
  onCheck
}: {
  title: ReactNode
  sub?: ReactNode
  lines?: ReactNode[]
  /** the badge glows (e.g. "you are here", or a skill for your level) */
  lit?: boolean
  /** faded (e.g. a skill for a later level) */
  dim?: boolean
  /** done: the circle shows its tick and the text is struck through */
  checked?: boolean
  /** shows the game's round checkbox in place of the badge; clicking it calls this */
  onCheck?: () => void
}) {
  return (
    <div className={`qt-item${lit ? ' lit' : ''}${dim ? ' dim' : ''}${checked ? ' checked' : ''}`}>
      <div className="qt-title">
        {title}
        {sub && <span className="qt-sub"> {sub}</span>}
      </div>
      <div className="qt-rule">
        {onCheck ? <button className="qt-check" data-grab title={checked ? 'Not done: bring it back' : 'Done: check it off'} onClick={onCheck} /> : <span className="qt-icon" />}
      </div>
      {lines.map((l, i) => (
        <div key={i} className="qt-obj">
          <span className="qt-bullet" />
          <span>{l}</span>
        </div>
      ))}
    </div>
  )
}
