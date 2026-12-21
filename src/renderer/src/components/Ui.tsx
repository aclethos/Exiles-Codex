// Small building blocks styled after the in-game character/inventory panels.
import type { ReactNode } from 'react'

/** A titled section. With onToggle, the game's arrow at the left of the bar folds it away. */
export function Section({ title, right, children, open = true, onToggle }: { title: string; right?: ReactNode; children: ReactNode; open?: boolean; onToggle?: () => void }) {
  return (
    <section className={`section${open ? '' : ' folded'}`}>
      <div className={`section-head${open ? ' open' : ''}`}>
        {onToggle && (
          <button className="caret section-caret" onClick={onToggle} title={open ? `Collapse ${title}` : `Expand ${title}`} aria-expanded={open}>
            {open ? 'Collapse' : 'Expand'}
          </button>
        )}
        <h2>{title}</h2>
      </div>
      {/* buttons and counts sit just below the bar, leaving the bar itself plain */}
      {open && right && <div className="section-right">{right}</div>}
      {open && children}
    </section>
  )
}

export function StatRow({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="stat-row">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ?? ''}`}>{value}</span>
    </div>
  )
}

export function Tile({ label, value, icon }: { label: string; value: ReactNode; icon?: ReactNode }) {
  return (
    <div className="tile">
      {icon && <div className="tile-icon">{icon}</div>}
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
    </div>
  )
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'stub'; children: ReactNode }) {
  return <div className={`notice notice-${kind}`}>{children}</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}
