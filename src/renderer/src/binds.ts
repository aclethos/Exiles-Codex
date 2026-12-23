// The player's own keys and buttons (Settings → Keybinds), kept up to date in every window.
import { useSyncExternalStore } from 'react'
import { keysOf, padBindsOf, type KeyAction, type Keys, type PadBinds } from '../../shared/binds'

let keys: Keys = keysOf({ keys: {} })
let pad: PadBinds = padBindsOf({ padButtons: {} })
const listeners = new Set<() => void>()
const listen = (l: () => void): (() => void) => (listeners.add(l), () => void listeners.delete(l))

async function load(): Promise<void> {
  const r = await window.poe.settings.get()
  if (!r.ok) return
  keys = keysOf(r.data)
  pad = padBindsOf(r.data)
  listeners.forEach((l) => l())
}
export const useKeys = (): Keys => useSyncExternalStore(listen, () => keys)
export const usePadBinds = (): PadBinds => useSyncExternalStore(listen, () => pad)
export const padBinds = (): PadBinds => pad

// ------------------------------------------------------------------ key names

const NAMED: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv', NumpadDecimal: 'numdec', NumpadEnter: 'Enter'
}
export function keyName(e: KeyboardEvent): string | null {
  // letters and digits by what the keyboard layout calls them, which is how Windows registers them
  if ((e.keyCode >= 65 && e.keyCode <= 90) || (e.keyCode >= 48 && e.keyCode <= 57)) return String.fromCharCode(e.keyCode)
  if (/^F\d+$/.test(e.code)) return e.code
  const num = /^Numpad(\d)$/.exec(e.code)
  return num ? `num${num[1]}` : (NAMED[e.code] ?? null)
}
export const modsOf = (e: KeyboardEvent): string[] => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter((m): m is string => Boolean(m))

/** A combination typed by hand, spelled our way; null if it isn't one. */
export function parseCombo(text: string): string | null {
  const parts = text.split('+').map((p) => p.trim()).filter(Boolean)
  const last = parts.pop()
  if (!last) return null
  const mods = parts.map((p) => ({ ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', shift: 'Shift' })[p.toLowerCase()])
  if (mods.some((m) => !m)) return null
  const known = [...Object.values(NAMED), ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`), ...Array.from({ length: 10 }, (_, i) => `num${i}`)]
  const name = /^[a-z0-9]$/i.test(last) ? last.toUpperCase() : /^esc$/i.test(last) ? 'Escape' : known.find((k) => k.toLowerCase() === last.toLowerCase())
  return name ? [...['Ctrl', 'Alt', 'Shift'].filter((m) => mods.includes(m)), name].join('+') : null
}

/** Whether this press is the player's key for something. A bound digit also answers on the number pad. */
export function isKey(e: KeyboardEvent, action: KeyAction): boolean {
  if (e.metaKey) return false
  const want = keys[action]
  const name = keyName(e)
  if (!want || !name) return false
  const mods = modsOf(e)
  return [...mods, name].join('+') === want || [...mods, name.replace(/^num(\d)$/, '$1')].join('+') === want
}

/** On while Quick set listens: then every key is just a key. */
export const catching = { on: false }

export function startBinds(): void {
  void load()
  window.poe.on('settings:changed', () => void load())
  // A key set for closing acts as Esc, which every dialog and menu listens for.
  addEventListener(
    'keydown',
    (e) => {
      if (catching.on || e.key === 'Escape' || !isKey(e, 'close')) return
      const at = e.target instanceof Element ? e.target : document.body
      // a plain character is text while typing
      if (at.closest('input:not([type=checkbox]):not([type=range]), textarea') && e.key.length === 1 && !e.ctrlKey && !e.altKey) return
      e.preventDefault()
      e.stopImmediatePropagation()
      at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
    },
    true
  )
}
