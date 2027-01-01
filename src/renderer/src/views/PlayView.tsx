// Play tab: what the game log says right now, session tracking, the campaign checklist,
// trade whispers, and the switches for the over-the-game tools.
import { useEffect, useState } from 'react'
import { ago, money, useLoad } from '../lib'
import { Empty, Notice, Section, StatRow } from '../components/Ui'
import { HideoutsSection } from './Hideouts'
import { SearchSection } from './SearchBuilder'
import { CAMPAIGN, actOfArea, zoneMatches } from '../../../shared/campaign'
import { replies } from '../float/whisperReplies'
import { DEFAULT_DANGER, WAYSTONE_MODS, modGroup } from '../../../shared/waystoneMods'
import type { CampaignProgress, CharacterInfo, PlaySession, Settings, SessionInfo } from '../../../shared/types'

const dur = (ms: number) => {
  const m = Math.round(ms / 60000)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

// A sample waystone, so the popup can be tried without the game.
const SAMPLE = `Item Class: Waystones
Rarity: Rare
Doom Trail
Waystone (Tier 15)
--------
Waystone Tier: 15
Item Quantity: +38% (augmented)
Item Rarity: +24% (augmented)
Monster Pack Size: +12% (augmented)
--------
Item Level: 79
--------
Monsters deal 30% of Damage as Extra Fire
Players have 40% less Recovery Rate of Life and Energy Shield
Monsters have 25% increased Area of Effect
Area has patches of Burning Ground
--------
Can be used in a Map Device, allowing you to enter a Map.`

export default function PlayView() {
  const game = useLoad(() => window.poe.game.state(), ['game:state'])
  const settings = useLoad(() => window.poe.settings.get())
  const chars = useLoad(() => window.poe.game.characters(), ['game:state'])
  const g = game.data

  return (
    <div>
      <Section title="Right Now">
        {g?.logPath ? (
          <>
            <StatRow
              label="Character"
              value={
                <span className="row char-now">
                  <CharacterPicker name={g.character ?? ''} chars={chars.data ?? []} />
                  {g.character && (g.charClass || g.level) ? <span className="muted small">{[g.charClass, g.level && `level ${g.level}`].filter(Boolean).join(' · ')}</span> : null}
                </span>
              }
            />
            <StatRow label="Zone" value={g.zone ? `${g.zone}${g.areaLevel ? ` · area level ${g.areaLevel}` : ''}` : (g.areaId ?? '—')} />
            {g.enteredAt && <StatRow label="Entered" value={ago(g.enteredAt)} />}
          </>
        ) : (
          <Notice kind="error">{g?.logError ?? 'Reading the game log…'}</Notice>
        )}
        {settings.data && <LogPath s={settings.data} found={g?.logPath ?? null} onSaved={() => game.reload()} />}
      </Section>
      <SessionSection />
      <SearchSection />
      <ToolsSection />
      <WhispersSection />
      <HideoutsSection />
      <CampaignSection zone={g?.zone} areaId={g?.areaId} character={g?.character} />
    </div>
  )
}

function LogPath({ s, found, onSaved }: { s: Settings; found: string | null; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [val, setVal] = useState(s.logPath)
  if (!open)
    return (
      <div className="muted small row">
        <span className="grow mono ellipsis" title={found ?? ''}>{found ? found : 'Game log not found'}</span>
        <button className="btn tiny" onClick={() => setOpen(true)}>Change</button>
      </div>
    )
  return (
    <div className="row">
      <input className="input mono grow" placeholder="…\Path of Exile 2\logs\Client.txt (empty = find it)" value={val} onChange={(e) => setVal(e.target.value)} />
      <button
        className="btn small"
        onClick={async () => {
          await window.poe.settings.update({ logPath: val.trim() })
          setOpen(false)
          setTimeout(onSaved, 300)
        }}
      >
        Save
      </button>
    </div>
  )
}

// ---------------------------------------------------------------- sessions
function SessionSection() {
  const s = useLoad(() => window.poe.session.info(), ['session:changed', 'holdings:changed', 'overlay:shown'])
  const [err, setErr] = useState<string | null>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [])
  const run = async (fn: () => Promise<{ ok: boolean; data?: SessionInfo; error?: string }>) => {
    setErr(null)
    const r = await fn()
    if (r.ok && r.data) s.setData(r.data)
    else setErr(r.error ?? 'Failed')
  }
  const info = s.data
  const c = info?.current
  const div = info?.divineInExalted ?? 0

  return (
    <Section
      title="Session"
      right={
        c ? (
          <>
            <button className="btn small" title="Value your stash now, from the stacks recorded in Wealth" onClick={() => run(window.poe.session.snapshot)}>Value stash</button>
            <button className="btn small" onClick={() => run(window.poe.session.stop)}>End</button>
          </>
        ) : (
          <button className="btn small" onClick={() => run(window.poe.session.start)}>Start</button>
        )
      }
    >
      {err && <Notice kind="error">{err}</Notice>}
      {c ? <SessionStats p={c} div={div} live /> : <p className="muted small">A session starts by itself when you enter a map, and ends after 45 minutes without a zone change. Record your stacks in Wealth at the start and end to see profit per hour.</p>}
      {!!info?.past.length && (
        <>
          <div className="row">
            <span className="stat-label grow">Earlier sessions</span>
            <button className="btn tiny" onClick={() => run(window.poe.session.clear)}>Clear</button>
          </div>
          <table className="mini-table small">
            <tbody>
              {info.past.slice(0, 6).map((p) => (
                <tr key={p.start}>
                  <td>{new Date(p.start).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{dur((p.end ?? p.lastActive) - p.start)}</td>
                  <td>{p.maps} maps</td>
                  <td className="right">{profit(p) !== null ? money(profit(p)!, div) : <span className="muted">no value</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Section>
  )
}

const profit = (p: PlaySession) => (p.startWealth && p.endWealth && p.endWealth.ts > p.startWealth.ts ? p.endWealth.total - p.startWealth.total : null)

function SessionStats({ p, div, live }: { p: PlaySession; div: number; live?: boolean }) {
  const now = live ? Date.now() : (p.end ?? p.lastActive)
  const length = now - p.start
  const mapMs = p.mapMs + (live && p.inMapSince ? now - p.inMapSince : 0)
  const gain = profit(p)
  return (
    <div className="session-grid">
      <StatRow label="Playing for" value={dur(length)} />
      <StatRow label="Maps" value={`${p.maps}${p.maps ? ` · ${dur(mapMs / p.maps)} each` : ''}`} />
      <StatRow label="Time in maps" value={length ? `${dur(mapMs)} (${Math.round((mapMs / length) * 100)}%)` : '—'} />
      <StatRow
        label="Stash change"
        tone={gain === null ? undefined : gain >= 0 ? 'good' : 'bad'}
        value={gain === null ? (p.startWealth ? 'Value the stash again later' : 'No starting value yet') : `${money(gain, div)} · ${money(gain / Math.max(length / 3600000, 0.25), div)}/h`}
      />
    </div>
  )
}

// ---------------------------------------------------------------- tools
function ToolsSection() {
  const s = useLoad(() => window.poe.settings.get())
  const [msg, setMsg] = useState<string | null>(null)
  if (!s.data) return null
  const st = s.data
  const set = async (patch: Partial<Settings>) => {
    const r = await window.poe.settings.update(patch)
    if (r.ok) s.setData(r.data)
  }

  return (
    <Section title="Over the Game">
      <div className="tool-row">
        <label className="row">
          <input type="checkbox" checked={st.priceCheck} onChange={(e) => set({ priceCheck: e.target.checked })} />
          <b>Price check</b>
        </label>
        <p className="muted small">
          Hover an item in game and press Ctrl+C. A popup shows its poe.ninja price, a trade search with its mods, waystone warnings, and
          which filter rule shows it, with buttons to hide or highlight that base.
        </p>
        <button
          className="btn tiny"
          onClick={async () => {
            const r = await window.poe.price.test(SAMPLE)
            setMsg(r.ok ? null : r.error)
          }}
        >
          Try it with a sample waystone
        </button>
        {msg && <Notice kind="error">{msg}</Notice>}
        <details className="small">
          <summary>Waystone mods to warn about ({st.dangerMods.length})</summary>
          <WarnList list={st.dangerMods} onChange={(dangerMods) => set({ dangerMods })} />
        </details>
      </div>
      <div className="tool-row">
        <div className="row">
          <b className="grow">Build guide</b>
          <button className="btn small" onClick={() => window.poe.guide.open()}>Pin over game</button>
        </div>
        <p className="muted small">A small window with your build's skills, supports and gear notes for your current level.</p>
      </div>
      <div className="tool-row">
        <div className="row">
          <b className="grow">Stash prices</b>
          <button className="btn small" onClick={() => window.poe.stash.open()}>Show over stash</button>
        </div>
        <p className="muted small">Prices on top of the stash grid. Not working for now: it needs where each item sits in your stash, which only the removed browser extension provided. Ctrl+C copies don't include a position, so it has no tabs to show.</p>
      </div>
      <div className="tool-row">
        <label className="row">
          <input type="checkbox" checked={st.whisperAlerts} onChange={(e) => set({ whisperAlerts: e.target.checked })} />
          <b>Trade whisper cards</b>
        </label>
        <p className="muted small">A card at the top of the screen when someone wants to buy. Its buttons copy a chat line (invite, trade, sold…) to paste in game.</p>
      </div>
    </Section>
  )
}

/** The waystone warning list: pick mods from the game's list; typing your own is still possible. */
function WarnList({ list, onChange }: { list: string[]; onChange: (l: string[]) => void }) {
  const all = useLoad(() => window.poe.price.waystoneMods())
  const [typing, setTyping] = useState(false)
  const [own, setOwn] = useState('')
  const mods = all.data ?? WAYSTONE_MODS
  const left = mods.filter((m) => !list.includes(m))
  const groups = [...new Set(left.map(modGroup))].sort()
  const add = (m: string) => {
    const t = m.trim()
    if (t && !list.includes(t)) onChange([...list, t].slice(0, 60))
  }
  const show = (m: string) => m.replace(/#/g, 'X')

  return (
    <div className="warn-list">
      <div className="warn-chips">
        {!list.length && <span className="muted">No warnings. Pick mods below.</span>}
        {list.map((m) => (
          <span key={m} className="chip warn">
            {show(m)}
            <button className="chip-x" title="Remove" onClick={() => onChange(list.filter((x) => x !== m))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="row">
        {/* Rebuilt after each pick (key), so it never keeps a stale selection. */}
        <select
          key={list.join('|')}
          className="input small grow"
          defaultValue=""
          onChange={(e) => {
            const v = e.target.value
            if (v === '__own') setTyping(true)
            else if (v) add(v)
          }}
        >
          <option value="">Add a mod to warn about…</option>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {left
                .filter((m) => modGroup(m) === g)
                .sort()
                .map((m) => (
                  <option key={m} value={m}>
                    {show(m)}
                  </option>
                ))}
            </optgroup>
          ))}
          <option value="__own">Type my own…</option>
        </select>
        <button className="btn tiny" title="Back to the starting list" onClick={() => onChange([...DEFAULT_DANGER])}>
          Reset
        </button>
      </div>
      {typing && (
        <div className="row">
          <input className="input small grow" autoFocus placeholder="Part of the mod's text, e.g. Extra Fire" value={own} onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (add(own), setOwn(''), setTyping(false))} />
          <button className="btn tiny" onClick={() => (add(own), setOwn(''), setTyping(false))}>
            Add
          </button>
        </div>
      )}
      <p className="muted">X stands for any number, so a mod warns at every roll.</p>
    </div>
  )
}

// ---------------------------------------------------------------- whispers
function WhispersSection() {
  const w = useLoad(() => window.poe.game.whispers(), ['game:whisper'])
  const [copied, setCopied] = useState<string | null>(null)
  const list = (w.data ?? []).slice(0, 12)
  return (
    <Section
      title="Trade Whispers"
      right={
        <button
          className="btn small"
          disabled={!list.length}
          onClick={async () => {
            await window.poe.game.clearWhispers()
            w.reload()
          }}
        >
          Clear
        </button>
      }
    >
      {!list.length ? (
        <Empty>No whispers in this game session's log yet.</Empty>
      ) : (
        list.map((m) => (
          <div key={m.id} className={`whisper ${m.dir}`}>
            <div className="row">
              <span className="muted small">{m.dir === 'from' ? 'From' : 'To'}</span>
              <b>{m.who}</b>
              <span className="grow" />
              <span className="muted small">{ago(m.ts)}</span>
            </div>
            <div className="small">{m.buy ? <>Buy <b>{m.buy.item}</b> for {m.buy.price}{m.buy.tab !== undefined && <span className="muted"> · tab “{m.buy.tab}” ({m.buy.left}, {m.buy.top})</span>}</> : m.text}</div>
            {m.dir === 'from' && m.buy && (
              <div className="row wrap">
                {replies(m).map((r) => (
                  <button
                    key={r.label}
                    className="btn tiny"
                    title={`Copies “${r.text}”`}
                    onClick={async () => {
                      await window.poe.game.copy(r.text)
                      setCopied(m.id + r.label)
                    }}
                  >
                    {copied === m.id + r.label ? 'Copied' : r.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- campaign
/**
 * The game's log doesn't name the character on login, and names party members the same way as you,
 * so the player says which one they're on. A picked character counts as theirs from then on.
 */
export function CharacterPicker({ name, chars }: { name: string; chars: CharacterInfo[] }) {
  if (!chars.length && !name) return null
  const mine = chars.filter((c) => c.mine)
  const others = chars.filter((c) => !c.mine)
  if (name && !chars.some((c) => c.name === name)) mine.unshift({ name, mine: true, charClass: '', level: 0 })
  const label = (c: CharacterInfo) => (c.level ? `${c.name} (${c.level})` : c.name)
  return (
    <select
      className="input small char-pick"
      title="The character you're playing. The game doesn't say when you log in, so pick it here; after that it follows your level-ups, deaths and chat."
      value={name}
      onChange={(e) => window.poe.game.setCharacter(e.target.value)}
    >
      {!name && <option value="">Character…</option>}
      <optgroup label="Your characters">
        {mine.map((c) => (
          <option key={c.name} value={c.name}>
            {label(c)}
          </option>
        ))}
      </optgroup>
      {others.length > 0 && (
        <optgroup label="Others in the log">
          {others.map((c) => (
            <option key={c.name} value={c.name}>
              {label(c)}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}

function CampaignSection({ zone, areaId, character }: { zone?: string; areaId?: string; character?: string }) {
  const name = character ?? ''
  const [prog, setProg] = useState<CampaignProgress | null>(null)
  useEffect(() => {
    let live = true
    const load = () => window.poe.campaign.progress(name).then((r) => live && r.ok && setProg(r.data))
    load()
    const off = window.poe.on('campaign:changed', load)
    return () => {
      live = false
      off()
    }
  }, [name])
  const p = { data: prog, setData: setProg }
  const [openAct, setOpenAct] = useState<number | null>(null)
  const done = new Set(p.data?.done ?? [])
  const act = openAct ?? actOfArea(areaId) ?? 1
  const sum = (k: 'points' | 'spirit' | 'res') => CAMPAIGN.filter((c) => done.has(c.id)).reduce((n, c) => n + (c[k] ?? 0), 0)
  const total = (k: 'points' | 'spirit') => CAMPAIGN.reduce((n, c) => n + (c[k] ?? 0), 0)
  const [hud, setHud] = useState(false)
  useEffect(() => {
    window.poe.hud.isOpen().then((r) => r.ok && setHud(r.data))
  }, [])

  return (
    <Section
      title="Campaign Bonuses"
    >
      <div className="row camp-head">
        <span className="muted small grow">
          {name ? `${name}: ` : ''}
          {sum('points')}/{total('points')} passive points · {sum('spirit')}/{total('spirit')} Spirit · {done.size}/{CAMPAIGN.length} done
        </span>
        <button
          className={`btn small${hud ? ' active' : ''}`}
          title="Draw the bonuses still to get on the left of the screen, like the game's quest tracker"
          onClick={() => window.poe.hud.toggle().then((r) => r.ok && setHud(r.data))}
        >
          {hud ? 'Hide from HUD' : 'Show on HUD'}
        </button>
      </div>
      <div className="row wrap act-tabs" data-pad-tabs="button">
        {[1, 2, 3, 4, 5, 6].map((a) => {
          const left = CAMPAIGN.filter((c) => c.act === a && !done.has(c.id)).length
          return (
            <button key={a} className={`btn small act-btn ${a === act ? 'active' : ''}`} onClick={() => setOpenAct(a)}>
              Act {a} {left ? <span className="muted">· {left}</span> : '✓'}
            </button>
          )
        })}
      </div>
      {CAMPAIGN.filter((c) => c.act === act).map((c) => (
        <label key={c.id} className={`camp-row ${done.has(c.id) ? 'done' : ''} ${zoneMatches(c, zone) ? 'here' : ''}`}>
          <input type="checkbox" checked={done.has(c.id)} onChange={() => window.poe.campaign.toggle(name, c.id).then((r) => r.ok && p.setData(r.data))} />
          <div>
            <div>
              <b>{c.reward}</b> <span className="muted small">· {c.zone}</span>
              {zoneMatches(c, zone) && <span className="tag-here">you are here</span>}
            </div>
            <div className="small muted">{c.task}</div>
          </div>
        </label>
      ))}
    </Section>
  )
}
