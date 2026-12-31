import { useEffect, useRef, useState } from 'react'
import { useLoad } from '../lib'
import { Notice, Section } from '../components/Ui'
import type { Settings, SettingsPatch } from '../../../shared/types'
import { SOUNDS, playSound } from '../uiSound'
import { Slider } from '../components/Slider'
import type { SoundSlot } from '../../../shared/types'
import { APP_NAME } from '../../../shared/brand'
import { PAD_CONTROLS, padBindsOf, type PadAction } from '../../../shared/binds'
import UpdatePanel from '../components/UpdatePanel'
import CrashLogPanel from '../components/CrashLogPanel'
import DiscordPanel from '../components/DiscordPanel'
import KeybindsSection from '../components/KeybindsSection'

const LINUX = navigator.userAgent.includes('Linux')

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
      setForm(s.data)
    }
  }, [s.data])

  if (!s.data) return s.error ? <Notice kind="error">{s.error}</Notice> : null
  const saved: Settings = s.data

  const changed = (keys: (keyof SettingsPatch)[]) => keys.some((k) => (form[k] ?? '') !== (saved[k] ?? ''))
  const generalKeys: (keyof SettingsPatch)[] = ['hideOnBlur', 'gamepad', 'gamepadGuide', 'gamepadGameBar', 'gamepadPriceCheck', 'league', 'gameDocsDir']

  const pads = padBindsOf(saved)
  const padName = (a: PadAction, none: string) => {
    const c = pads[a]
    return c ? PAD_CONTROLS[c].label : none
  }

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

  async function saveKeys(patch: SettingsPatch): Promise<string | null> {
    const r = await window.poe.settings.update(patch)
    if (!r.ok) return r.error
    s.setData(r.data)
    return null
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


      <Section
        title="General"
        right={
          <button className="btn small primary" disabled={!changed(generalKeys)} onClick={saveGeneral}>
            Save
          </button>
        }
      >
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
          <span className="stat-label">{padName('open', 'Controller')} button opens {APP_NAME}</span>
        </label>
        {!LINUX && <label className="field inline">
          <input
            type="checkbox"
            checked={form.gamepadGameBar !== false}
            disabled={form.gamepad === false || form.gamepadGuide === false}
            onChange={(e) => setForm({ ...form, gamepadGameBar: e.target.checked })}
          />
          <span className="stat-label">Keep Game Bar off the Guide button while {APP_NAME} runs</span>
        </label>}
        <label className="field inline">
          <input type="checkbox" checked={form.gamepadPriceCheck !== false} disabled={form.gamepad === false} onChange={(e) => setForm({ ...form, gamepadPriceCheck: e.target.checked })} />
          <span className="stat-label">{padName('copy', 'The controller')} price-checks the selected item in game (presses Ctrl+C for you)</span>
        </label>
        <span className="muted small">
          The sticks move and scroll; what each button does is under Keybinds.{' '}
          {LINUX
            ? "Steam uses the Guide button too: if both open, turn off Steam's under Settings → Controller, or pick another button here."
            : `While ${APP_NAME} runs it turns off Windows' Game Bar controller button and puts it back when it quits (Win+G still opens Game Bar).`}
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

      <KeybindsSection saved={saved} save={saveKeys} />

      <SoundsSection saved={saved} save={saveNow} />

      <DiscordPanel saved={saved} save={saveNow} />

      <CrashLogPanel />

      <p className="muted small about-note">
        {APP_NAME} isn't affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile art and sounds are © Grinding Gear Games.
      </p>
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

/** The overlay's own volume; interface sounds on/off, and a sound + volume per action. Saves as you go. */
function SoundsSection({ saved, save }: { saved: Settings; save: (p: SettingsPatch) => Promise<void> }) {
  // Slider values live here while dragging and are saved when the drag ends.
  const [overall, setOverall] = useState(saved.soundVolume)
  const [levels, setLevels] = useState(saved.soundLevels)
  const level = (k: SoundSlot): number => levels[k] ?? 100
  const off = !saved.uiSounds

  return (
    <Section title="Sound">
      <div className="field">
        <span className="stat-label">Overlay volume</span>
        <div className="row sound-row" data-silent>
          <Slider
            className="grow"
            value={overall}
            title="Overlay volume"
            onChange={setOverall}
            onCommit={(v) => {
              void save({ soundVolume: v })
              void playSound(saved.soundClick, level('soundClick'), v)
            }}
          />
          <span className="mono small sound-pct">{overall}%</span>
        </div>
        <span className="muted small">Everything the overlay plays: interface sounds, Skill Preview videos and filter sounds. The game's volume doesn't change it.</span>
      </div>
      <label className="field inline">
        <input type="checkbox" checked={saved.uiSounds} onChange={(e) => void save({ uiSounds: e.target.checked })} />
        <span className="stat-label">Play the game's interface sounds</span>
      </label>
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
