// Every key and controller button the app reacts to, and what each is set to. Settings keep only what
// the player changed; anything else follows the defaults here.
import type { Settings } from './types'

export const DEFAULT_HOTKEY = 'Ctrl+Shift+Space'

// ------------------------------------------------------------------ keyboard

export type KeyAction = 'undo' | 'close' | 'str' | 'dex' | 'int'
export const KEY_ACTIONS: { id: KeyAction; label: string; hint: string; key: string }[] = [
  { id: 'close', label: 'Close a dialog or menu', hint: 'Esc always works too', key: 'Escape' },
  { id: 'undo', label: 'Undo', hint: 'Passive tree and filter editor', key: 'Ctrl+Z' },
  { id: 'str', label: 'Attribute: Strength', hint: 'On an attribute passive in the tree', key: '1' },
  { id: 'dex', label: 'Attribute: Dexterity', hint: 'On an attribute passive in the tree', key: '2' },
  { id: 'int', label: 'Attribute: Intelligence', hint: 'On an attribute passive in the tree', key: '3' }
]
export type Keys = Record<KeyAction, string>

export function keysOf(s: Pick<Settings, 'keys'>): Keys {
  return Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, s.keys?.[a.id] ?? a.key])) as Keys
}

// ------------------------------------------------------------------ controller

export type PadControl = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'ls' | 'rs' | 'up' | 'down' | 'left' | 'right' | 'view' | 'menu' | 'guide'
/** What each button is called, and its bit in what the controller reports (triggers have none). */
export const PAD_CONTROLS: Record<PadControl, { label: string; bit: number }> = {
  a: { label: 'A', bit: 0x1000 },
  b: { label: 'B', bit: 0x2000 },
  x: { label: 'X', bit: 0x4000 },
  y: { label: 'Y', bit: 0x8000 },
  lb: { label: 'LB', bit: 0x100 },
  rb: { label: 'RB', bit: 0x200 },
  lt: { label: 'LT', bit: 0 },
  rt: { label: 'RT', bit: 0 },
  ls: { label: 'Left stick click', bit: 0x40 },
  rs: { label: 'Right stick click', bit: 0x80 },
  up: { label: 'D-pad up', bit: 0x1 },
  down: { label: 'D-pad down', bit: 0x2 },
  left: { label: 'D-pad left', bit: 0x4 },
  right: { label: 'D-pad right', bit: 0x8 },
  view: { label: 'View', bit: 0x20 },
  menu: { label: 'Menu', bit: 0x10 },
  guide: { label: 'Guide', bit: 0x400 }
}
export const PAD_LIST = Object.keys(PAD_CONTROLS) as PadControl[]

export type PadAction =
  | 'open' | 'copy' | 'windows' | 'swap'
  | 'select' | 'back' | 'context' | 'settings'
  | 'tabPrev' | 'tabNext' | 'innerPrev' | 'innerNext'
  | 'cursor' | 'cursor2' | 'up' | 'down' | 'left' | 'right'

/** where it works: in the game with none of our windows in front, in our windows, or both. */
export const PAD_ACTIONS: { id: PadAction; label: string; hint?: string; button: PadControl; where: 'game' | 'app' | 'both' }[] = [
  { id: 'open', label: 'Open and close the overlay', button: 'guide', where: 'both' },
  { id: 'copy', label: 'Price check or copy an item', hint: 'In game, on the selected item. Presses Ctrl+C once.', button: 'ls', where: 'game' },
  { id: 'windows', label: 'Next window', hint: 'Moves between the open windows', button: 'view', where: 'both' },
  { id: 'swap', label: 'Swap with the passive tree', hint: 'While the tree is open beside the overlay', button: 'ls', where: 'app' },
  { id: 'select', label: 'Select', button: 'a', where: 'app' },
  { id: 'back', label: 'Back or close', button: 'b', where: 'app' },
  { id: 'context', label: 'Right-click', button: 'x', where: 'app' },
  { id: 'settings', label: 'Settings or editor menu', button: 'menu', where: 'app' },
  { id: 'tabPrev', label: 'Previous tab', button: 'lb', where: 'app' },
  { id: 'tabNext', label: 'Next tab', button: 'rb', where: 'app' },
  { id: 'innerPrev', label: 'Previous inner tab or page up', button: 'lt', where: 'app' },
  { id: 'innerNext', label: 'Next inner tab or page down', button: 'rt', where: 'app' },
  { id: 'cursor', label: 'Free cursor', button: 'rs', where: 'app' },
  { id: 'cursor2', label: 'Free cursor (second button)', button: 'ls', where: 'app' },
  { id: 'up', label: 'Move up', hint: 'The left stick always moves too', button: 'up', where: 'app' },
  { id: 'down', label: 'Move down', button: 'down', where: 'app' },
  { id: 'left', label: 'Move left', button: 'left', where: 'app' },
  { id: 'right', label: 'Move right', button: 'right', where: 'app' }
]
/** '' = no button */
export type PadBinds = Record<PadAction, PadControl | ''>

export function padBindsOf(s: Pick<Settings, 'padButtons'>): PadBinds {
  return Object.fromEntries(PAD_ACTIONS.map((a) => [a.id, s.padButtons?.[a.id] ?? a.button])) as PadBinds
}

/** Two actions that can't share a button: they work in the same place. Swapping with the tree goes
 *  before the free cursor, so those two may. */
export function padClash(a: PadAction, b: PadAction): boolean {
  if (a === b) return false
  const pair = [a, b]
  if (pair.includes('swap') && pair.some((x) => x === 'cursor' || x === 'cursor2')) return false
  if (pair.every((x) => x === 'cursor' || x === 'cursor2')) return false
  const [wa, wb] = pair.map((x) => PAD_ACTIONS.find((p) => p.id === x)!.where)
  return wa === wb || wa === 'both' || wb === 'both'
}

/** Gives an action a button. Whatever used it there takes the action's old one, or none if that clashes. */
export function rebindPad(binds: PadBinds, id: PadAction, to: PadControl | ''): { binds: PadBinds; moved: PadAction[] } {
  const next = { ...binds, [id]: to }
  const old = binds[id]
  const moved: PadAction[] = []
  if (to)
    for (const { id: other } of PAD_ACTIONS) {
      if (next[other] !== to || !padClash(id, other)) continue
      const free = old && !PAD_ACTIONS.some((p) => p.id !== other && next[p.id] === old && padClash(other, p.id))
      next[other] = free ? old : ''
      moved.push(other)
    }
  return { binds: next, moved }
}

const TRIGGER = 120 // of 255
type Raw = { b: number; lt: number; rt: number }
export const isDown = (raw: Raw, c: PadControl | ''): boolean => c !== '' && (c === 'lt' ? raw.lt > TRIGGER : c === 'rt' ? raw.rt > TRIGGER : Boolean(raw.b & PAD_CONTROLS[c].bit))

/** The page (renderer/pad.ts) knows actions by the buttons they started on; this puts the player's in their place. */
const PAGE: [PadAction, number][] = [
  ['select', 0x1000], ['back', 0x2000], ['context', 0x4000], ['settings', 0x10], ['tabPrev', 0x100], ['tabNext', 0x200],
  ['cursor', 0x80], ['cursor2', 0x80], ['up', 0x1], ['down', 0x2], ['left', 0x4], ['right', 0x8]
]
export function toPage<T extends Raw>(raw: T, binds: PadBinds, swaps: boolean): T {
  const on = (a: PadAction): boolean => isDown(raw, binds[a]) && !(swaps && binds[a] === binds.swap)
  return { ...raw, b: PAGE.reduce((b, [a, bit]) => (on(a) ? b | bit : b), 0), lt: on('innerPrev') ? 255 : 0, rt: on('innerNext') ? 255 : 0 }
}

/** Settings from a file or a window: only known actions and buttons get through. */
export function cleanBinds(s: Partial<Pick<Settings, 'keys' | 'padButtons'>>): { keys: Partial<Keys>; padButtons: Partial<PadBinds> } {
  const keys: Partial<Keys> = {}
  for (const { id, key } of KEY_ACTIONS) {
    const v = s.keys?.[id]
    if (typeof v === 'string' && v.length <= 40 && v !== key) keys[id] = v
  }
  const padButtons: Partial<PadBinds> = {}
  for (const { id, button } of PAD_ACTIONS) {
    const v = s.padButtons?.[id]
    if (typeof v === 'string' && v !== button && (v === '' || v in PAD_CONTROLS)) padButtons[id] = v
  }
  return { keys, padButtons }
}
