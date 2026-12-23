// Settings → Keybinds: every key and controller button the app reacts to. Each can be typed or picked
// from a list, or set with "Quick set", which takes what you press and saves it once you let go.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_HOTKEY, KEY_ACTIONS, keysOf, PAD_ACTIONS, PAD_CONTROLS, PAD_LIST, padBindsOf, rebindPad, type KeyAction, type PadAction, type PadControl } from '../../../shared/binds'
import type { Settings, SettingsPatch } from '../../../shared/types'
import { catching, keyName, modsOf, parseCombo } from '../binds'
import GameSelect from './GameSelect'
import PadIcon from './PadIcon'
import { Notice, Section } from './Ui'

type Id = 'hotkey' | KeyAction
type Save = (patch: SettingsPatch) => Promise<string | null> // an error, or null when saved

const PAD_WAIT = 8 // seconds

/** The hotkey works everywhere, so a key like that would stop working in the game and everywhere else. */
const ALONE = /^(F\d+|Insert|Home|End|PageUp|PageDown|num.*)$/
/** Copying (price checks too), pasting and closing windows. */
const TAKEN = ['Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Alt+F4']
/** Needed for typing and choosing in our own windows. */
const NEEDED = /^(Shift\+)?(Enter|Tab|Space|Backspace|Delete|Up|Down|Left|Right)$/

function problem(id: Id, combo: string): string | null {
  const key = combo.replace(/^(Ctrl\+|Alt\+|Shift\+)*/, '')
  if (TAKEN.includes(combo)) return `${combo} is already used for something else. Try another.`
  if (id === 'hotkey') return /^(Ctrl|Alt)\+/.test(combo) || ALONE.test(key) ? null : `${combo} would stop working in the game. Add Ctrl or Alt, or use a key like F10.`
  if (combo === 'Escape' && id !== 'close') return 'Esc always closes dialogs and menus. Try another key.'
  if (NEEDED.test(combo)) return `${combo} is needed for typing and choosing. Try another.`
  return null
}

const labelOf = (id: Id): string => (id === 'hotkey' ? 'Open and close the overlay' : KEY_ACTIONS.find((a) => a.id === id)!.label)
const padLabel = (id: PadAction): string => PAD_ACTIONS.find((a) => a.id === id)!.label

export default function KeybindsSection({ saved, save }: { saved: Settings; save: Save }) {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [wait, setWait] = useState<Id | PadAction | null>(null) // the row Quick set is listening for
  const keys = keysOf(saved)
  const pad = padBindsOf(saved)

  async function commit(patch: SettingsPatch, text: string) {
    const error = await save(patch)
    setMsg(error ? { kind: 'error', text: error } : { kind: 'info', text })
  }

  async function resetAll() {
    if (!(await save({ hotkey: DEFAULT_HOTKEY, keys: {}, padButtons: {} }))) return setMsg({ kind: 'info', text: 'Every key and button is back to its default.' })
    // the default hotkey may belong to another app by now: the rest still goes back
    const error = await save({ keys: {}, padButtons: {} })
    setMsg({ kind: 'error', text: error ?? `Everything else is back to its default, but the overlay stays on ${saved.hotkey}: another app already uses ${DEFAULT_HOTKEY}.` })
  }

  function setKey(id: Id, combo: string) {
    const bad = combo ? problem(id, combo) : null
    if (bad) return setMsg({ kind: 'error', text: bad })
    if (id === 'hotkey') {
      const other = KEY_ACTIONS.find((a) => keys[a.id] === combo)
      if (other) return setMsg({ kind: 'error', text: `${combo} is set for "${other.label}". Change that one first.` })
      return void commit({ hotkey: combo || DEFAULT_HOTKEY }, `${labelOf(id)}: ${combo || DEFAULT_HOTKEY}.`)
    }
    if (combo && combo === saved.hotkey) return setMsg({ kind: 'error', text: `${combo} opens and closes the overlay. Try another.` })
    const next = { ...keys, [id]: combo }
    const other = combo && KEY_ACTIONS.find((a) => a.id !== id && keys[a.id] === combo)
    if (other) next[other.id] = keys[id] // the two trade places
    void commit({ keys: next }, `${labelOf(id)}: ${combo || 'not set'}.${other ? ` ${other.label} is now ${keys[id] || 'not set'}.` : ''}`)
  }

  function setPad(id: PadAction, to: PadControl | '') {
    const r = rebindPad(pad, id, to)
    const name = (c: PadControl | '') => (c ? PAD_CONTROLS[c].label : 'not set')
    void commit({ padButtons: r.binds }, `${padLabel(id)}: ${name(to)}.${r.moved.map((m) => ` ${padLabel(m)} is now ${name(r.binds[m])}.`).join('')}`)
  }

  const row = (id: Id | PadAction, label: string, hint: string | undefined, box: ReactNode) => (
    <div className="kb-row" key={id}>
      <div className="kb-name">
        <span className="stat-label">{label}</span>
        {hint && <span className="muted small">{hint}</span>}
      </div>
      {box}
      <button
        className={`btn small${wait === id ? ' primary' : ''}`}
        title="Press what you want; it is saved when you let go"
        onClick={() => {
          setMsg(null)
          setWait(wait === id ? null : id)
        }}
      >
        {wait === id ? 'Cancel' : 'Quick set'}
      </button>
    </div>
  )

  const keyRow = (id: Id, value: string, hint: string) =>
    row(
      id,
      labelOf(id),
      hint,
      wait === id ? (
        <KeyCatcher
          onDone={(combo) => {
            setWait(null)
            if (combo) setKey(id, combo)
          }}
        />
      ) : (
        <KeyBox
          label={labelOf(id)}
          value={value}
          onSet={(text) => {
            const combo = text.trim() ? parseCombo(text) : ''
            if (combo === null) setMsg({ kind: 'error', text: `"${text}" isn't a key. Write it like Ctrl+Shift+Space or F10, or use Quick set.` })
            else if (combo !== value) setKey(id, combo)
          }}
        />
      )
    )

  return (
    <Section
      title="Keybinds"
      open={open}
      onToggle={() => {
        setOpen(!open)
        setWait(null)
      }}
      right={
        <button className="btn small" onClick={() => void resetAll()}>
          Reset all
        </button>
      }
    >
      <div className="muted small">Press Quick set, then the keys or button you want. It saves when you let go.</div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <div className="kb-head">Keyboard</div>
      {keyRow('hotkey', saved.hotkey, 'Works in the game too')}
      {KEY_ACTIONS.map((a) => keyRow(a.id, keys[a.id], a.hint))}
      <div className="muted small">Price checks use the game's own Ctrl+C, which can't be changed here.</div>

      <div className="kb-head">Controller</div>
      {PAD_ACTIONS.map((a) =>
        row(
          a.id,
          a.label,
          a.hint,
          wait === a.id ? (
            <PadCatcher
              onDone={(c) => {
                setWait(null)
                if (c) setPad(a.id, c)
              }}
              onTimeout={() => {
                setWait(null)
                setMsg({ kind: 'error', text: 'No button was pressed. Is the controller on?' })
              }}
            />
          ) : (
            <div className="kb-pad">
              <PadIcon action={a.id} />
              <GameSelect
                value={pad[a.id]}
                title={a.label}
                placeholder="Not set"
                empty="Not set"
                groups={[{ label: '', options: PAD_LIST.map((c) => ({ value: c, label: PAD_CONTROLS[c].label })) }]}
                onChange={(v) => v !== pad[a.id] && setPad(a.id, v as PadControl | '')}
              />
            </div>
          )
        )
      )}
      <div className="muted small">The left stick moves and the right stick scrolls or zooms, whatever the buttons are set to.</div>
    </Section>
  )
}

/** The key typed by hand: saved on Enter or when you leave the box. */
function KeyBox({ label, value, onSet }: { label: string; value: string; onSet: (text: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <input
      className="input"
      aria-label={label}
      placeholder="Not set"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      onBlur={() => {
        setText(value)
        if (text !== value) onSet(text)
      }}
    />
  )
}

/** Shows the keys being held; done with them once they are all let go, or with null for Esc. */
function KeyCatcher({ onDone }: { onDone: (combo: string | null) => void }) {
  const [shown, setShown] = useState('')
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    // the present hotkey would close the overlay instead of reaching us
    void window.poe.settings.captureHotkey(true)
    catching.on = true
    const held = new Set<string>()
    let combo = ''
    const down = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.key === 'Escape' || e.metaKey) return done.current(null)
      held.add(e.code)
      if (['Control', 'Shift', 'Alt', 'AltGraph'].includes(e.key)) {
        if (!combo) setShown([...modsOf(e), '…'].join('+'))
        return
      }
      const name = keyName(e)
      if (!name) return
      combo = [...modsOf(e), name].join('+')
      setShown(combo)
    }
    const up = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
      held.delete(e.code)
      // a release can go missing (Shift with the number pad): the modifiers' own state decides for them
      for (const c of held) if ((/^Control/.test(c) && !e.ctrlKey) || (/^Shift/.test(c) && !e.shiftKey) || (/^Alt/.test(c) && !e.altKey)) held.delete(c)
      if (held.size) return
      if (combo) done.current(combo)
      else setShown('')
    }
    const stop = (): void => done.current(null)
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', stop)
      void window.poe.settings.captureHotkey(false)
      catching.on = false
    }
  }, [])

  return <input className="input" readOnly value={shown || 'Press keys…'} title="Esc cancels" />
}

/** Waits for a controller button; the main process holds every button back meanwhile. */
function PadCatcher({ onDone, onTimeout }: { onDone: (c: PadControl | null) => void; onTimeout: () => void }) {
  const [left, setLeft] = useState(PAD_WAIT)
  const done = useRef({ onDone, onTimeout })
  done.current = { onDone, onTimeout }

  useEffect(() => {
    void window.poe.pad.capture(true)
    const off = window.poe.on('pad:captured', (c) => done.current.onDone(c as PadControl))
    const until = Date.now() + PAD_WAIT * 1000
    const timer = setInterval(() => {
      const s = Math.ceil((until - Date.now()) / 1000)
      if (s <= 0) done.current.onTimeout()
      else setLeft(s)
    }, 250)
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      done.current.onDone(null)
    }
    const stop = (): void => done.current.onDone(null)
    window.addEventListener('keydown', esc, true)
    window.addEventListener('blur', stop)
    return () => {
      off()
      clearInterval(timer)
      window.removeEventListener('keydown', esc, true)
      window.removeEventListener('blur', stop)
      void window.poe.pad.capture(false)
    }
  }, [])

  return <input className="input" readOnly value={`Press a button… ${left}`} title="Esc cancels" />
}
