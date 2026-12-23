// The controller button an action is on, as the game draws it. Follows Settings → Keybinds.
import { PAD_CONTROLS, type PadAction, type PadControl } from '../../../shared/binds'
import { usePadBinds } from '../binds'
import stickL from '../assets/game/pad/ls.png'
import stickR from '../assets/game/pad/rs.png'

const FILES = import.meta.glob<string>('../assets/game/pad/*.png', { eager: true, import: 'default' })
/** ls.png and rs.png are the sticks being moved; their clicks are lsb.png and rsb.png. */
export const padPicture = (c: PadControl): string => FILES[`../assets/game/pad/${c === 'ls' ? 'lsb' : c === 'rs' ? 'rsb' : c}.png`]

export default function PadIcon({ action, className }: { action: PadAction | 'stickL' | 'stickR'; className?: string }) {
  const binds = usePadBinds()
  if (action === 'stickL' || action === 'stickR') return <img className={className} src={action === 'stickL' ? stickL : stickR} alt={action === 'stickL' ? 'Left stick' : 'Right stick'} />
  const c = binds[action]
  return c ? <img className={className} src={padPicture(c)} alt={PAD_CONTROLS[c].label} title={PAD_CONTROLS[c].label} /> : <span className="pad-none">not set</span>
}
