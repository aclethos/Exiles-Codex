import { useEffect, useRef, useState } from 'react'
import { useLoad } from '../lib'
import { Notice, Section } from '../components/Ui'
import type { Settings, SettingsPatch } from '../../../shared/types'
import { SOUNDS, playSound } from '../uiSound'
import { Slider } from '../components/Slider'
import type { SoundSlot } from '../../../shared/types'
import { APP_NAME } from '../../../shared/brand'
import UpdatePanel from '../components/UpdatePanel'

type Msg = { kind: 'info' | 'error'; text: string } | null

export default function SettingsView() {
  const s = useLoad(() => window.poe.settings.get())
  const leagues = useLoad(() => window.poe.ninja.leagues())
  const [form, setForm] = useState<SettingsPatch>({})
  const [msg, setMsg] = useState<Msg>(null)
  const loaded = useRef(false)

  // Fill the form once. Later saves must not overwrite fields still being edited.
  useEffect(() => {
    if (s.data && !loaded.current) {
      loaded.current = true
      const { hasSession: _h, ...rest } = s.data
      setForm(rest)
    }
  }, [s.data])

  if (!s.data) return s.error ? <Notice kind="error">{s.error}</Notice> : null
  const saved: Settings = s.data

  const changed = (keys: (keyof SettingsPatch)[]) => keys.some((k) => (form[k] ?? '') !== (saved[k] ?? ''))
  const generalKeys: (keyof SettingsPatch)[] = ['hotkey', 'hideOnBlur', 'gamepad', 'gamepadGuide', 'gamepadGameBar', 'gamepadPriceCheck', 'league', 'gameDocsDir']

  const field = (key: keyof SettingsPatch, label: string, hint?: string, placeholder?: string) => (
    <label className="field">
      <span className="stat-label">{label}</span>
      <input className="input" placeholder={placeholder} value={String(form[key] ?? '')} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
      {hint && <span className="muted small">{hint}</span>}
    </label>
  )

  async function saveNow(patch: SettingsPatch) {
    const r = await window.poe.settings.update(patch)
    if (r.ok) s.setData(r.data)
    else setMsg({ kind: 'error', text: r.error })
  }

  async function saveGeneral() {
    const patch = Object.fromEntries(generalKeys.map((k) => [k, form[k]])) as SettingsPatch
    const r = await window.poe.settings.update(patch)
    setMsg(r.ok ? { kind: 'info', text: 'Settings saved.' } : { kind: 'error', text: r.error })
    if (r.ok) s.setData(r.data)
  }

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <UpdatePanel />

      {saved.hasSession && (
        <Notice>
          A POESESSID is still stored, but nothing uses it now, and the extension doesn't need it either.{' '}
          <button
            className="btn tiny"
            onClick={async () => {
              const r = await window.poe.settings.clearSession()
              if (r.ok) {
                s.setData(r.data)
                setMsg({ kind: 'info', text: 'Stored session removed.' })
              }
            }}
          >
            Remove it
          </button>
        </Notice>
      )}

      <Section
        title="General"
        right={
          <button className="btn small primary" disabled={!changed(generalKeys)} onClick={saveGeneral}>
            Save
          </button>
        }
      >
        {field('hotkey', 'Toggle hotkey', 'Electron accelerator, e.g. Ctrl+Shift+Space or F10')}
        <label className="field inline">
          <input type="checkbox" checked={Boolean(form.hideOnBlur)} onChange={(e) => setForm({ ...form, hideOnBlur: e.target.checked })} />
          <span className="stat-label">Hide when the game is clicked</span>
        </label>
        <label className="field inline">
          <input type="checkbox" checked={form.gamepad !== false} onChange={(e) => setForm({ ...form, gamepad: e.target.checked })} />
          <span className="stat-label">Xbox controller</span>
        </label>
        <label className="field inline">
          <input type="checkbox" checked={form.gamepadGuide !== false} disabled={form.gamepad === false} onChange={(e) => setForm({ ...form, gamepadGuide: e.target.checked })} />
          <span className="stat-label">Guide button opens {APP_NAME}</span>
        </label>
        <label className="field inline">
          <input
            type="checkbox"
            checked={form.gamepadGameBar !== false}
            disabled={form.gamepad === false || form.gamepadGuide === false}
            onChange={(e) => setForm({ ...form, gamepadGameBar: e.target.checked })}
          />
          <span className="stat-label">Keep Game Bar off the Guide button while {APP_NAME} runs</span>
        </label>
        <label className="field inline">
          <input type="checkbox" checked={form.gamepadPriceCheck !== false} disabled={form.gamepad === false} onChange={(e) => setForm({ ...form, gamepadPriceCheck: e.target.checked })} />
          <span className="stat-label">Left stick click price-checks the selected item in game (presses Ctrl+C for you)</span>
        </label>
        <span className="muted small">
          Stick or D-pad moves, A selects, B goes back, X right-clicks, LB / RB change tabs, LT / RT inner tabs or a page, right stick scrolls, left stick click
          gives a free cursor, View moves between windows, Menu opens settings. While {APP_NAME} runs it turns off
          Windows' Game Bar controller button and puts it back when it quits (Win+G still opens Game Bar).
        </span>
        <label className="field">
          <span className="stat-label">League</span>
          <select className="input" value={form.league ?? ''} onChange={(e) => setForm({ ...form, league: e.target.value })}>
            <option value="">Current league (automatic)</option>
            {(leagues.data ?? []).map((l) => (
              <option key={l.name} value={l.name}>
                {l.displayName}
                {l.current ? '' : ' (previous)'}
              </option>
            ))}
          </select>
          <span className="muted small">Used for prices and wealth tracking</span>
        </label>
        {field('gameDocsDir', 'Game documents folder', 'Holds BuildPlanner, filters and poe2_production_Config.ini')}
      </Section>

      <SoundsSection saved={saved} save={saveNow} />

    </>
  )
}

const SLOTS: [SoundSlot, string, string][] = [
  ['soundOpen', 'Window opens', 'open'],
  ['soundClose', 'Window closes (X)', 'close'],
  ['soundTab', 'Tab switch', 'click'],
  ['soundClick', 'Button click', 'click'],
  ['soundSettings', 'Options button (gear)', 'click']
]

/** Interface sounds: on/off, overall volume, and a sound + volume per action. Saves as you go. */
function SoundsSection({ saved, save }: { saved: Settings; save: (p: SettingsPatch) => Promise<void> }) {
  // Slider values live here while dragging and are saved when the drag ends.
  const [overall, setOverall] = useState(saved.soundVolume)
  const [levels, setLevels] = useState(saved.soundLevels)
  const level = (k: SoundSlot): number => levels[k] ?? 100
  const off = !saved.uiSounds

  return (
    <Section title="Interface Sounds">
      <label className="field inline">
        <input type="checkbox" checked={saved.uiSounds} onChange={(e) => void save({ uiSounds: e.target.checked })} />
        <span className="stat-label">Play the game's interface sounds</span>
      </label>
      <div className="field">
        <span className="stat-label">Overall volume</span>
        <div className="row sound-row" data-silent>
          <Slider
            className="grow"
            value={overall}
            disabled={off}
            onChange={setOverall}
            onCommit={(v) => {
              void save({ soundVolume: v })
              void playSound(saved.soundClick, level('soundClick'), v)
            }}
          />
          <span className="mono small sound-pct">{overall}%</span>
        </div>
        <span className="muted small">On top of the game's master and sound effects volume. Pick each sound by ear; ▶ plays it.</span>
      </div>
      {SLOTS.map(([key, label, group]) => (
        <div key={key} className="field">
          <span className="stat-label">{label}</span>
          <div className="row sound-row" data-silent>
            <select className="input grow" value={saved[key]} disabled={off} onChange={(e) => void save({ [key]: e.target.value })}>
              <option value="">None</option>
              {/* this action's own kind first, then every other sound */}
              {[group, ...['open', 'close', 'click'].filter((g) => g !== group)].map((g) => (
                <optgroup key={g} label={g === 'open' ? 'Window opens' : g === 'close' ? 'Window closes' : 'Clicks'}>
                  {SOUNDS.filter((id) => id.startsWith(g)).map((id) => (
                    <option key={id} value={id}>
                      {id.replace(/-/g, ' ')}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <Slider
              value={level(key)}
              disabled={off || !saved[key]}
              title={`${label} volume`}
              onChange={(v) => setLevels({ ...levels, [key]: v })}
              onCommit={(v) => {
                const next = { ...levels, [key]: v }
                void save({ soundLevels: next })
                void playSound(saved[key], v, overall)
              }}
            />
            <span className="mono small sound-pct">{level(key)}%</span>
            <button className="btn small" disabled={!saved[key]} title="Play" onClick={() => void playSound(saved[key], level(key), overall)}>
              ▶
            </button>
          </div>
        </div>
      ))}
    </Section>
  )
}
