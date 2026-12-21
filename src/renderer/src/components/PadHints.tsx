// The controller's button hints, as the game shows them along the bottom of a panel. Shown only in
// controller mode (opened or used with the controller).
import { usePadConnected } from '../pad'
import a from '../assets/game/pad/a.png'
import b from '../assets/game/pad/b.png'
import x from '../assets/game/pad/x.png'
import y from '../assets/game/pad/y.png'
import ls from '../assets/game/pad/ls.png'
import rs from '../assets/game/pad/rs.png'
import lb from '../assets/game/pad/lb.png'
import menu from '../assets/game/pad/menu.png'

const ICONS = { a, b, x, y, ls, rs, lb, menu }
export type PadButton = keyof typeof ICONS

export default function PadHints({ items }: { items: [PadButton, string][] }) {
  if (!usePadConnected()) return null
  return (
    <div className="pad-hints">
      {items.map(([k, text]) => (
        <span key={k + text}>
          <img src={ICONS[k]} alt="" />
          {text}
        </span>
      ))}
    </div>
  )
}
