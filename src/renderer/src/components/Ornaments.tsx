// The overlay's frame pieces. The art itself is the game's own (assets/game, used from the
// player's install for personal use); these only place it.

/** Title text, set on the gold plaque in the header art. */
export function TitlePlaque({ title }: { title: string }) {
  return <div className="plaque">{title}</div>
}

/** The game's thin divider with its small centre ornament. */
export function Divider({ className = '' }: { className?: string }) {
  return <div className={`game-divider ${className}`} aria-hidden />
}
