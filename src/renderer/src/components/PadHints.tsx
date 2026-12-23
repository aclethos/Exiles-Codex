// The controller's button hints, as the game shows them along the bottom of a panel. Shown only in
// controller mode (opened or used with the controller).
import { usePadConnected } from '../pad'
import PadIcon from './PadIcon'
import type { PadAction } from '../../../shared/binds'

export default function PadHints({ items }: { items: [PadAction | 'stickL' | 'stickR', string][] }) {
  if (!usePadConnected()) return null
  return (
    <div className="pad-hints">
      {items.map(([k, text]) => (
        <span key={k + text}>
          <PadIcon action={k} />
          {text}
        </span>
      ))}
    </div>
  )
}
