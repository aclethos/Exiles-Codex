// The build's gear laid out like the game's inventory. Each slot holds two things in one place:
//  - the build's gear notes (what the game's Build Planner shows), behind the planner icon at top left;
//  - the DPS simulator's item, with Create, Paste and Unique buttons at top right.
// Every button is a real button, and the windows are GameDialogs, so the controller does it all.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Affinities, { type Worn } from './Affinities'
import GameDialog from './GameDialog'
import { modLabel } from '../modLabel'
import GameSelect from './GameSelect'
import GameText from './GameText'
import type { BuildFile, SimBase, SimItemCheck, SimModGroup, SimUnique } from '../../../shared/types'
import type { SimApi } from './DpsSim'
import panel from '../assets/game/inventory/panel.png'
import planner from '../assets/game/inventory/planner.png'
import swap1On from '../assets/game/inventory/swap1-on.png'
import swap1Off from '../assets/game/inventory/swap1-off.png'
import swap2On from '../assets/game/inventory/swap2-on.png'
import swap2Off from '../assets/game/inventory/swap2-off.png'
import flaskLife from '../assets/game/inventory/flask-life.png'
import flaskMana from '../assets/game/inventory/flask-mana.png'
import swapMini from '../assets/game/inventory/swap-mini.png'
import iconCraft from '../assets/game/inventory/icon-craft.png'
import iconPaste from '../assets/game/inventory/icon-paste.png'
import iconUnique from '../assets/game/inventory/icon-unique.png'
import charms from '../assets/game/inventory/charms.png'
import slotFrame from '../assets/game/inventory/slot.png'
import { jewelArt } from '../tree/jewels'
import { isJewelSlot, itemHead, jewelNumber } from '../../../shared/jewels'
import { TIMELESS, timelessOf, withNumber, type Faction } from '../../../shared/timeless'

type Slot = NonNullable<BuildFile['inventory_slots']>[number]

// Where each slot sits on the game's inventory background (1310 × 1018 px), and its Build Planner id.
const W = 1310
const TOP = 40 // the art's black strip and corner flourishes above the frame are cut off
const H = 1018 - TOP
const py = (y: number) => pct(y - TOP, H)
interface Place { sim: string; label: string; id: string; bases?: string; x: number; y: number; w: number; h: number; art?: string; small?: boolean }
const BASE: Place[] = [
  { sim: 'Helmet', label: 'Helmet', id: 'Helm1', x: 542, y: 72, w: 226, h: 225 },
  { sim: 'Body Armour', label: 'Body Armour', id: 'BodyArmour1', x: 542, y: 308, w: 226, h: 330 },
  { sim: 'Amulet', label: 'Amulet', id: 'Amulet1', x: 802, y: 283, w: 120, h: 120, small: true },
  { sim: 'Ring 1', label: 'Left Ring', id: 'Ring1', x: 388, y: 413, w: 120, h: 120, small: true },
  { sim: 'Ring 2', label: 'Right Ring', id: 'Ring2', x: 802, y: 413, w: 120, h: 120, small: true },
  { sim: 'Gloves', label: 'Gloves', id: 'Gloves1', x: 283, y: 545, w: 225, h: 225 },
  { sim: 'Boots', label: 'Boots', id: 'Boots1', x: 802, y: 545, w: 226, h: 225 },
  { sim: 'Belt', label: 'Belt', id: 'Belt1', x: 542, y: 650, w: 226, h: 120 },
  { sim: 'Flask 1', label: 'Life Flask', id: 'Flask1@0', x: 330, y: 790, w: 118, h: 163, art: flaskLife },
  { sim: 'Flask 2', label: 'Mana Flask', id: 'Flask1@1', x: 862, y: 790, w: 118, h: 163, art: flaskMana },
  { sim: 'Charm 1', label: 'Charm 1', id: 'Trinket1@2', x: 491, y: 818, w: 110, h: 119, small: true },
  { sim: 'Charm 2', label: 'Charm 2', id: 'Trinket1@3', x: 601, y: 818, w: 110, h: 119, small: true },
  { sim: 'Charm 3', label: 'Charm 3', id: 'Trinket1@4', x: 711, y: 818, w: 110, h: 119, small: true }
]
const WEAPONS = (set: 1 | 2): Place[] => [
  { sim: set === 1 ? 'Weapon 1' : 'Weapon 1 Swap', label: set === 1 ? 'Weapon' : 'Weapon (swap)', id: set === 1 ? 'Weapon1' : 'Weapon2', x: 130, y: 97, w: 224, h: 436 },
  { sim: set === 1 ? 'Weapon 2' : 'Weapon 2 Swap', label: set === 1 ? 'Off-hand' : 'Off-hand (swap)', id: set === 1 ? 'Offhand1' : 'Offhand2', x: 956, y: 97, w: 224, h: 436 }
]
const pct = (v: number, of: number) => `${(v / of) * 100}%`

/** "Flask1@1" -> the Build Planner slot it means; old names ("Helm", "Charm1") are read too. */
function slotKey(s: Slot): string {
  const id = s.inventory_id
  const x = s.slot_x ?? 0
  if (id === 'Charm1') return `Trinket1@${x + 2}`
  if (/^(Helm|BodyArmour|Gloves|Boots|Amulet|Belt)$/.test(id)) return `${id}1`
  if (id === 'Ring') return 'Ring1'
  if (id === 'Flask1' || id === 'Trinket1') return `${id}@${x}`
  return id
}

export default function SimInventory({ api, slots, onNotes }: { api: SimApi; slots: Slot[]; onNotes: (s: Slot[]) => void }) {
  const [set, setSet] = useState<1 | 2>(1)
  const [notesFor, setNotesFor] = useState<Place | null>(null)
  const [createFor, setCreateFor] = useState<Place | null>(null)
  const [uniqueFor, setUniqueFor] = useState<Place | null>(null)
  const places = [...WEAPONS(set), ...BASE]
  const notes = useMemo(() => {
    const m = new Map<string, Slot>()
    for (const s of slots) m.set(slotKey(s), s)
    return m
  }, [slots])
  const items = api.sim?.items ?? {}
  const jewels = useJewels(api.file, items)

  // what affinities count: the weapon set showing and everything else worn, not flasks and charms
  const worn = places.filter((p) => items[p.sim] && !/^(Flask|Charm)/.test(p.sim)).map((p): Worn => ({ label: p.label, name: itemHead(items[p.sim]).name, text: items[p.sim] }))
  const jewelTexts = useMemo(() => Object.entries(items).filter(([slot]) => isJewelSlot(slot)).map(([, t]) => t), [items])

  function saveNotes(p: Place, unique: string, text: string) {
    const [id, xs] = p.id.split('@')
    const x = Number(xs ?? 0)
    const rest = slots.filter((s) => slotKey(s) !== p.id)
    const cur = notes.get(p.id)
    const next: Slot = { ...(cur ?? { inventory_id: id, slot_x: x, slot_y: 0 }), inventory_id: id, slot_x: x }
    if (unique.trim()) next.unique_name = unique.trim()
    else delete next.unique_name
    if (text.trim()) next.additional_text = text
    else delete next.additional_text
    onNotes(next.unique_name || next.additional_text ? [...rest, next] : rest)
  }

  const tools = (p: Place, text?: string) => (
    <div className="inv-tools">
      <button className="inv-tool" onClick={() => setCreateFor(p)} title={text ? `Edit this ${p.label.toLowerCase()}` : `Create ${/^[aeiou]/i.test(p.label) ? 'an' : 'a'} ${p.label.toLowerCase()}`}>
        <img src={iconCraft} alt="Create" />
      </button>
      <button className="inv-tool" onClick={() => api.pasteItem(p.sim)} title="Paste the item you copied in game (Ctrl+C, or your controller's copy button)">
        <img src={iconPaste} alt="Paste" />
      </button>
      <button className="inv-tool" onClick={() => setUniqueFor(p)} title="Pick a unique">
        <img src={iconUnique} alt="Unique" />
      </button>
    </div>
  )

  return (
    <div className="inv">
      <div className="inv-panel" style={{ backgroundImage: `url(${panel})`, aspectRatio: `${W} / ${H}` }}>
        {/* weapon sets, as in game: I / II tabs sitting on each weapon slot, and a narrow slot beside it
            showing the other set's weapon (click it to swap, like the game's weapon swap) */}
        {[130, 956].map((x, side) => (
          <div key={x}>
            {([1, 2] as const).map((n) => (
              <button
                key={n}
                className={`inv-swap-tab ${set === n ? 'on' : ''}`}
                style={{ left: pct(x + 55 + (n - 1) * 57, W), top: py(65), width: pct(57, W), height: pct(49, H) }}
                onClick={() => setSet(n)}
                title={n === 1 ? 'Weapon set I' : 'Weapon set II'}
                aria-pressed={set === n}
              >
                <img src={n === 1 ? (set === 1 ? swap1On : swap1Off) : set === 2 ? swap2On : swap2Off} alt={n === 1 ? 'I' : 'II'} />
              </button>
            ))}
            {(() => {
              const other = WEAPONS(set === 1 ? 2 : 1)[side]
              const t = items[other.sim]
              const h = t ? itemHead(t) : null
              return (
                <button
                  className="inv-mini"
                  style={{ left: pct(side ? 1184 : 19, W), top: py(97), width: pct(102, W), height: pct(218, H), backgroundImage: `url(${swapMini})` }}
                  onClick={() => setSet(set === 1 ? 2 : 1)}
                  title={`Weapon set ${set === 1 ? 'II' : 'I'}: ${h ? h.name : 'empty'} (click to swap)`}
                >
                  {h && <span className={`r-${h.rarity}`}>{h.name}</span>}
                </button>
              )
            })()}
          </div>
        ))}
        <img className="inv-art" src={charms} alt="" style={{ left: pct(489, W), top: py(818), width: pct(332, W), height: pct(119, H) }} />
        {places.map((p) => {
          const text = items[p.sim]
          const head = text ? itemHead(text) : null
          const note = notes.get(p.id)
          const hasNote = Boolean(note?.unique_name || note?.additional_text?.trim())
          return (
            <div
              key={p.sim}
              className={`inv-slot ${p.small ? 'small' : ''} ${head ? 'filled' : ''}`}
              style={{ left: pct(p.x, W), top: py(p.y), width: pct(p.w, W), height: pct(p.h, H) }}
            >
              {p.art && <img className="inv-slot-art" src={p.art} alt="" />}
              <button className={`inv-note ${hasNote ? 'on' : ''}`} onClick={() => setNotesFor(p)} title={`${p.label}: gear notes${hasNote ? '' : ' (none yet)'}`}>
                <img src={planner} alt="Notes" />
              </button>
              {tools(p, text)}
              {head && (
                <div className={`inv-item r-${head.rarity}`}>
                  <span>{head.name}</span>
                  {head.base && <span className="inv-item-base">{head.base}</span>}
                </div>
              )}
              {(head || hasNote) && (
                <div className="inv-tip">
                  <div className="inv-tip-title">{p.label}</div>
                  {text && <pre className={`inv-tip-item r-${head!.rarity}`}>{text}</pre>}
                  {hasNote && (
                    <div className="inv-tip-note">
                      {note?.unique_name && <div className="unique-name">{note.unique_name}</div>}
                      {note?.additional_text && <GameText text={note.additional_text} />}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {jewels.places.length > 0 && (
        <div className="inv-jewels">
          <div className="inv-jewels-head">
            Jewels <span className="muted small">{jewels.open} {jewels.open === 1 ? 'socket' : 'sockets'} on the passive tree</span>
          </div>
          <div className="inv-jewels-row">
            {jewels.places.map((p) => {
              const text = items[p.sim]
              const head = text ? itemHead(text) : null
              const art = text ? jewelArt(head!.name, head!.base || head!.name, text) : undefined
              return (
                <div key={p.sim} className={`inv-slot small jewel ${head ? 'filled' : ''}`} style={{ backgroundImage: `url(${slotFrame})` }}>
                  {art && <img className="inv-gem" src={art} alt="" />}
                  {head && !jewels.used.has(p.sim) && <span className="inv-loose" title="Not in a socket yet, so it isn't counted. Press Passive tree and click a jewel socket.">Unused</span>}
                  {tools(p, text)}
                  {head && (
                    <div className={`inv-item r-${head.rarity}`}>
                      <span>{head.name}</span>
                    </div>
                  )}
                  {text && (
                    <div className="inv-tip">
                      <div className="inv-tip-title">{p.label}</div>
                      <pre className={`inv-tip-item r-${head!.rarity}`}>{text}</pre>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
      <Affinities key={api.file} file={api.file} worn={worn} jewels={jewelTexts} />
      <div className="muted small inv-help">
        <img src={planner} alt="" className="inv-help-icon" /> gear notes for the game's Build Planner (saved with the build). Top right of each slot: create an item, paste one you copied in game, or pick a unique. Those items are only for the DPS simulator and are kept beside the build.
      </div>

      {notesFor && <NotesDialog place={notesFor} slot={notes.get(notesFor.id)} onSave={(u, t) => (saveNotes(notesFor, u, t), setNotesFor(null))} onClose={() => setNotesFor(null)} />}
      {createFor && (
        <ItemCreator
          place={createFor}
          text={items[createFor.sim]}
          onSave={async (t) => {
            await api.setItem(createFor.sim, t)
            setCreateFor(null)
          }}
          onClose={() => setCreateFor(null)}
        />
      )}
      {uniqueFor && <UniqueDialog place={uniqueFor} onPick={async (u) => (await api.setItem(uniqueFor.sim, u.text), setUniqueFor(null))} onClose={() => setUniqueFor(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------- jewels

/** One slot per jewel socket the tree has now (unsaved changes there included), and any jewels beyond that. */
function useJewels(file: string, items: Record<string, string>): { places: Place[]; open: number; used: Set<string> } {
  const [on, setOn] = useState<{ open: string[]; sockets: Record<string, string> }>({ open: [], sockets: {} })
  const mine = Object.keys(items).filter(isJewelSlot)
  // Voices, and an item that allocates a socket, change how many there are
  const key = Object.entries(items).filter(([slot, t]) => isJewelSlot(slot) || /^Allocates /im.test(t)).map(([slot, t]) => slot + t).join()
  useEffect(() => {
    let live = true
    let run = 0
    const load = async () => {
      const mineRun = ++run
      const r = await window.poe.tree.jewels(file)
      if (live && r.ok && mineRun === run) setOn(r.data)
    }
    void load()
    const again = (p: unknown) => (p as { file: string }).file === file && void load()
    const off = [window.poe.on('tree:draft', again), window.poe.on('tree:saved', again), window.poe.on('sim:changed', again)]
    return () => {
      live = false
      off.forEach((f) => f())
    }
  }, [file, key])
  const used = new Set(on.open.map((id) => on.sockets[id]).filter((slot) => slot && items[slot]))
  // as many as there are sockets, counting from 1; jewels already made always show
  const slots = new Set(mine)
  for (let i = 1; slots.size < on.open.length && i < 100; i++) slots.add(`Jewel ${i}`)
  const places = [...slots].sort((a, b) => jewelNumber(a) - jewelNumber(b)).map((sim): Place => ({ sim, label: sim, id: sim, bases: 'Jewel', x: 0, y: 0, w: 0, h: 0, small: true }))
  return { places, open: on.open.length, used }
}

// ---------------------------------------------------------------- gear notes

function NotesDialog({ place, slot, onSave, onClose }: { place: Place; slot?: Slot; onSave: (unique: string, text: string) => void; onClose: () => void }) {
  const [unique, setUnique] = useState(slot?.unique_name ?? '')
  const [text, setText] = useState(slot?.additional_text ?? '')
  return (
    <GameDialog title={`${place.label} notes`} onClose={onClose}>
      <div className="muted small">What the game's Build Planner shows on this slot. Save the build afterwards to keep it.</div>
      <label className="gd-field">
        <span className="stat-label">Unique item (optional)</span>
        <input className="input" value={unique} placeholder="e.g. Kalandra's Touch" onChange={(e) => setUnique(e.target.value)} />
      </label>
      <label className="gd-field">
        <span className="stat-label">Notes</span>
        <textarea className="input gear-text" rows={7} value={text} placeholder="Base type, mods to look for…" onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="gd-actions">
        <button className="btn small" onClick={onClose}>Cancel</button>
        <button className="btn small primary" onClick={() => onSave(unique, text)}>Done</button>
      </div>
    </GameDialog>
  )
}

// ---------------------------------------------------------------- uniques

function UniqueDialog({ place, onPick, onClose }: { place: Place; onPick: (u: SimUnique) => void; onClose: () => void }) {
  const [all, setAll] = useState<SimUnique[] | null>(null)
  const [bases, setBases] = useState<Set<string> | null>(null)
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState<SimUnique | null>(null) // a jewel that comes in several versions
  useEffect(() => {
    window.poe.sim.uniques('').then((r) => setAll(r.ok ? r.data : []))
    window.poe.sim.bases(place.bases ?? place.sim).then((r) => setBases(new Set(r.ok ? r.data.map((b) => b.name) : [])))
  }, [place.sim])
  const list = useMemo(() => {
    const l = (all ?? []).filter((u) => !bases || bases.has(u.base) || (place.bases && u.base === 'Timeless Jewel'))
    const s = q.trim().toLowerCase()
    return s ? l.filter((u) => u.name.toLowerCase().includes(s) || u.base.toLowerCase().includes(s)) : l
  }, [all, bases, q])
  if (chosen) return <VariantDialog unique={chosen} onPick={onPick} onBack={() => setChosen(null)} onClose={onClose} />
  return (
    <GameDialog title={`Unique ${place.label}`} onClose={onClose}>
      <input className="input" placeholder="Search uniques" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="gd-list">
        {(all === null || bases === null) && <div className="muted small">Loading…</div>}
        {all !== null && bases !== null && list.length === 0 && <div className="muted small">No uniques for this slot{q ? ' match' : ''}.</div>}
        {list.map((u) => (
          <button key={u.name + u.base} className="gd-row" onClick={() => (place.bases && variantsOf(u.text).names.length > 1 ? setChosen(u) : onPick(u))}>
            <span className="unique-name">{u.name}</span>
            <span className="muted small">{u.base}</span>
          </button>
        ))}
      </div>
    </GameDialog>
  )
}

/** The versions a unique comes in ("Variant: Medium Ring") and which are picked ("Selected Variant: 4"). */
function variantsOf(text: string): { names: string[]; picks: { line: string; at: number }[] } {
  return {
    names: [...text.matchAll(/^Variant: (.+?)\s*$/gm)].map((m) => m[1]),
    picks: [...text.matchAll(/^(Selected (?:Alt )?Variant(?: \w+)?): (\d+)\s*$/gm)].map((m) => ({ line: m[1], at: Number(m[2]) }))
  }
}
const pickVariant = (text: string, line: string, at: string) => text.replace(new RegExp(`^${line}: \\d+`, 'm'), `${line}: ${at}`)
/** Path of Building's own "everything at once" entry, not a jewel you can have. */
const testOnly = (name = '') => /test variant|^everything/i.test(name)

function VariantDialog({ unique, onPick, onBack, onClose }: { unique: SimUnique; onPick: (u: SimUnique) => void; onBack: () => void; onClose: () => void }) {
  const [text, setText] = useState(() => {
    const { names, picks } = variantsOf(unique.text)
    return picks.reduce((t, p) => (testOnly(names[p.at - 1]) ? pickVariant(t, p.line, '1') : t), unique.text)
  })
  const { names, picks } = variantsOf(text)
  const options = names.map((label, k) => ({ value: String(k + 1), label })).filter((o) => !testOnly(o.label))
  return (
    <GameDialog title={unique.name} onClose={onClose}>
      <div className="muted small">This jewel comes in several versions. Choose {picks.length > 1 ? 'its modifiers' : 'yours'}.</div>
      {picks.map((p, i) => (
        <label key={p.line} className="gd-field">
          <span className="stat-label">{picks.length > 1 ? `Modifier ${i + 1}` : 'Version'}</span>
          <GameSelect value={String(p.at)} title={p.line} placeholder="Choose" groups={[{ label: '', options }]} onChange={(v) => v && setText((t) => pickVariant(t, p.line, v))} />
        </label>
      ))}
      <div className="gd-actions">
        <button className="btn small" onClick={onBack}>Back</button>
        <button className="btn small primary" onClick={() => onPick({ ...unique, text })}>Save to slot</button>
      </div>
    </GameDialog>
  )
}

// ---------------------------------------------------------------- item creator

interface Chosen { group: SimModGroup; tier: number; values: number[] }
const ATTR_ORDER = ['Str', 'Dex', 'Int', 'Str/Dex', 'Str/Int', 'Dex/Int', 'Str/Dex/Int']
const RANGE = /\((-?[\d.]+)-(-?[\d.]+)\)/g

/** The choices for one "(a-b)" range, as list-box options. */
function rangeValues(a: number, b: number): number[] {
  const dec = !Number.isInteger(a) || !Number.isInteger(b)
  const step = dec ? 0.1 : Math.max(1, Math.ceil((b - a) / 60))
  const out: number[] = []
  for (let v = a; v <= b + 1e-9; v += step) out.push(dec ? Math.round(v * 10) / 10 : Math.round(v))
  if (out[out.length - 1] !== b) out.push(b)
  return out
}
const ranges = (line: string) => [...line.matchAll(RANGE)].map((m) => [Number(m[1]), Number(m[2])] as const)
/** One line with its "(a-b)" ranges filled in (or the top of each range). */
function fill(line: string, values?: number[]): string {
  let i = 0
  return line.replace(RANGE, (_m, _a, b) => String(values?.[i++] ?? Number(b)))
}
function tierLines(c: Chosen): string[] {
  const t = c.group.tiers[c.tier]
  let k = 0
  return t.lines.map((l) => {
    const n = ranges(l).length
    const v = c.values.slice(k, k + n)
    k += n
    return fill(l, v)
  })
}
const topValues = (g: SimModGroup, tier: number) => g.tiers[tier].lines.flatMap((l) => ranges(l).map(([, b]) => b))

function ItemCreator({ place, text, onSave, onClose }: { place: Place; text?: string; onSave: (t: string) => void; onClose: () => void }) {
  const old = place.bases ? timelessOf(text ?? '') : null // a timeless jewel being edited
  const [tab, setTab] = useState<'craft' | 'timeless' | 'text'>(old ? 'timeless' : text ? 'text' : 'craft')
  const [by, setBy] = useState<Faction>(old?.by ?? 'kalguur')
  const [number, setNumber] = useState(old ? String(old.number) : '')
  const [who, setWho] = useState(old?.who ?? TIMELESS.kalguur.who[0])
  const kind = TIMELESS[by]
  const numbered = number !== '' && Number(number) >= kind.min && Number(number) <= kind.max
  // the same kind keeps its other lines (desecrated modifiers)
  const timeless = !numbered ? '' : old?.by === by ? withNumber(text!, Number(number), who) : kind.text(Number(number), who)
  const [raw, setRaw] = useState(text ?? '')
  const [bases, setBases] = useState<SimBase[] | null>(null)
  const [base, setBase] = useState<SimBase | null>(null)
  const [rarity, setRarity] = useState<'Normal' | 'Magic' | 'Rare'>('Rare')
  const [name, setName] = useState('Simulated Item')
  const [ilvl, setIlvl] = useState(82)
  const [quality, setQuality] = useState(0)
  const [pool, setPool] = useState<SimModGroup[] | null>(null)
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [check, setCheck] = useState<SimItemCheck | null>(null)

  useEffect(() => {
    window.poe.sim.bases(place.bases ?? place.sim).then((r) => setBases(r.ok ? r.data : []))
  }, [place.sim])
  useEffect(() => {
    if (!base) return setPool(null)
    setPool(null)
    window.poe.sim.mods(base.name, ilvl).then((r) => setPool(r.ok ? r.data.groups : []))
  }, [base, ilvl])

  const most = (r: string) => (r === 'Rare' ? (place.bases ? 2 : 3) : r === 'Magic' ? 1 : 0) // rare jewels hold two and two
  const limit = most(rarity)
  const crafted = useMemo(() => {
    if (!base) return ''
    const out = [`Rarity: ${rarity}`]
    if (rarity === 'Rare') out.push(name.trim() || 'Simulated Item')
    out.push(base.name, '--------')
    if (quality > 0 && !place.bases) out.push(`Quality: +${quality}%`, '--------')
    if (base.subType === 'Radius') out.push('Radius: Small', '--------')
    out.push(`Item Level: ${ilvl}`)
    if (base.implicit) out.push('--------', ...base.implicit.split('\n').map((l) => `${fill(l)} (implicit)`))
    const mods = chosen.flatMap(tierLines)
    if (mods.length) out.push('--------', ...mods)
    return out.join('\n')
  }, [base, rarity, name, quality, ilvl, chosen])
  const current = tab === 'craft' ? crafted : tab === 'timeless' ? timeless : raw

  // PoB reads the text back, so we can say if anything won't count
  useEffect(() => {
    if (!current.trim()) return setCheck(null)
    const t = setTimeout(() => window.poe.sim.checkItem(current).then((r) => setCheck(r.ok ? r.data : null)), 250)
    return () => clearTimeout(t)
  }, [current])

  // base types grouped for the dropdown: weapons by kind, armour by attribute ("Str/Dex base"),
  // shields by both when the slot also takes other off-hands
  const byType = useMemo(() => {
    const list = bases ?? []
    const kinds = new Set(list.map((b) => b.type))
    const label = (b: SimBase) => b.subType === 'Radius' ? 'Time-Lost jewels' : place.bases ? 'Jewels' : (b.attr ? (kinds.size > 1 ? `${b.type}: ${b.attr} base` : `${b.attr} base`) : b.type)
    const rank = (b: SimBase) => (b.attr ? ATTR_ORDER.indexOf(b.attr) : -1)
    const m = new Map<string, SimBase[]>()
    for (const b of [...list].sort((x, y) => x.type.localeCompare(y.type) || rank(x) - rank(y))) m.set(label(b), [...(m.get(label(b)) ?? []), b])
    return [...m]
  }, [bases])
  /** One modifier line: pick its modifier (or none) from a dropdown. */
  function pickMod(type: 'Prefix' | 'Suffix', at: number, key: string) {
    setChosen((list) => {
      const mine = list.filter((c) => c.group.type === type)
      const old = mine[at]
      const g = pool?.find((x) => x.key === key)
      if (!g) return old ? list.filter((c) => c !== old) : list
      const next = { group: g, tier: 0, values: topValues(g, 0) }
      return old ? list.map((c) => (c === old ? next : c)) : [...list, next]
    })
  }

  return (
    <GameDialog title={text ? `Edit ${place.label}` : `Create ${place.label}`} width={560} onClose={onClose}>
      <div className="gd-tabs">
        <button className={`btn small ${tab === 'craft' ? 'primary' : ''}`} onClick={() => setTab('craft')}>Craft</button>
        {place.bases && <button className={`btn small ${tab === 'timeless' ? 'primary' : ''}`} onClick={() => setTab('timeless')}>Timeless</button>}
        <button className={`btn small ${tab === 'text' ? 'primary' : ''}`} onClick={() => (setTab('text'), tab === 'timeless' ? timeless && setRaw(timeless) : !raw && crafted && setRaw(crafted))}>Item text</button>
      </div>

      {tab === 'timeless' && (
        <>
          <div className="gd-timeless">
            {(Object.keys(TIMELESS) as Faction[]).map((k) => (
              <button key={k} className={by === k ? 'on' : ''} onClick={() => by !== k && (setBy(k), setWho(TIMELESS[k].who[0]))}>
                <span style={{ backgroundImage: `url(${slotFrame})` }}><img src={jewelArt(TIMELESS[k].name, 'Timeless Jewel', '')} alt="" /></span>
                <b className="unique-name">{TIMELESS[k].name}</b>
              </button>
            ))}
          </div>
          <div className="gd-grid two">
            <label className="gd-field">
              <span className="stat-label">Number ({kind.min} to {kind.max})</span>
              <input className="input" data-autofocus inputMode="numeric" value={number} placeholder={`${kind.min}`} onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 5))} />
            </label>
            <label className="gd-field">
              <span className="stat-label">{by === 'kalguur' ? 'By the line of' : 'In tribute to'}</span>
              <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
                {kind.who.map((w) => <option key={w}>{w}</option>)}
              </select>
            </label>
          </div>
          <div className="gd-implicit">{kind.line(number || '#', who)}</div>
          {number !== '' && !numbered && <div className="small bad">The number goes from {kind.min} to {kind.max}.</div>}
          <div className="muted small">Or copy the jewel in game (Ctrl+C) and paste it on the slot. What it does depends on the socket: put it in one on the passive tree. Don't have one yet? Click a socket there and choose Find a timeless jewel.</div>
        </>
      )}

      {tab === 'craft' && (
        <>
          <label className="gd-field">
            <span className="stat-label">Base type</span>
            <GameSelect
              value={base?.name ?? ''}
              disabled={bases === null}
              placeholder={bases === null ? 'Loading…' : 'Choose a base type'}
              title="Base type"
              groups={byType.map(([type, list]) => ({ label: type, options: list.map((b) => ({ value: b.name, label: b.name, note: b.level > 1 ? `level ${b.level}` : undefined })) }))}
              onChange={(v) => {
                setBase((bases ?? []).find((b) => b.name === v) ?? null)
                setChosen([])
              }}
            />
          </label>
          {base && (
            <>
              <div className="gd-grid">
                <label className="gd-field">
                  <span className="stat-label">Rarity</span>
                  <select className="input" value={rarity} onChange={(e) => { const r = e.target.value as typeof rarity; setRarity(r); const lim = most(r); setChosen((c) => c.filter((m, i) => c.slice(0, i + 1).filter((x) => x.group.type === m.group.type).length <= lim)) }}>
                    <option>Normal</option>
                    <option>Magic</option>
                    <option>Rare</option>
                  </select>
                </label>
                <label className="gd-field">
                  <span className="stat-label">Item level</span>
                  <select className="input" value={ilvl} onChange={(e) => setIlvl(Number(e.target.value))}>
                    {Array.from({ length: 100 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                {!place.bases && (
                  <label className="gd-field">
                    <span className="stat-label">Quality</span>
                    <select className="input" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
                      {Array.from({ length: 21 }, (_, i) => i).map((n) => <option key={n} value={n}>{n}%</option>)}
                    </select>
                  </label>
                )}
                {rarity === 'Rare' && (
                  <label className="gd-field wide">
                    <span className="stat-label">Name</span>
                    <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                )}
              </div>
              {base.implicit && <div className="gd-implicit">{base.implicit.split('\n').map((l, i) => <div key={i}>{fill(l)}</div>)}</div>}

              {(['Prefix', 'Suffix'] as const).flatMap((type) =>
                Array.from({ length: limit }, (_, at) => {
                  const c = chosen.filter((x) => x.group.type === type)[at]
                  const i = c ? chosen.indexOf(c) : -1
                  const taken = new Set(chosen.filter((x) => x !== c).map((x) => x.group.key))
                  return (
                <div key={type + at} className="gd-mod">
                  <span className={`gd-mod-kind ${type.toLowerCase()}`}>{type === 'Prefix' ? 'P' : 'S'}</span>
                  <div className="gd-pick">
                    <GameSelect
                      value={c?.group.key ?? ''}
                      disabled={!pool}
                      placeholder={pool ? `No ${type.toLowerCase()}` : 'Loading…'}
                      empty={`No ${type.toLowerCase()}`}
                      title={`${type} ${at + 1}`}
                      groups={[{ label: '', options: (pool ?? []).filter((g) => g.type === type && !taken.has(g.key)).map((g) => ({ value: g.key, label: modLabel(g.tiers[g.tiers.length - 1].lines, g.label).replace(/^(Small|Notable) Passive Skills in Radius also grant /, '$1 passives: '), note: `${g.tiers.length} tiers` })) }]}
                      onChange={(v) => pickMod(type, at, v)}
                    />
                  </div>
                  {c && (<>
                  <select
                    className="input gd-tier"
                    value={c.tier}
                    title="Tier"
                    onChange={(e) => {
                      const tier = Number(e.target.value)
                      setChosen((l) => l.map((x, j) => (j === i ? { ...x, tier, values: topValues(x.group, tier) } : x)))
                    }}
                  >
                    {c.group.tiers.map((t, k) => <option key={t.id} value={k}>T{k + 1}</option>)}
                  </select>
                  <span className="gd-mod-text">
                    {c.group.tiers[c.tier].lines.map((l, li) => {
                      const before = c.group.tiers[c.tier].lines.slice(0, li).reduce((n, x) => n + ranges(x).length, 0)
                      const parts = l.split(RANGE)
                      // split() with two groups gives text, a, b, text, a, b, text…
                      const nodes: ReactNode[] = []
                      for (let p = 0, r = 0; p < parts.length; p += 3, r++) {
                        nodes.push(<span key={`t${p}`}>{parts[p]}</span>)
                        if (p + 2 < parts.length) {
                          const vi = before + r
                          const opts = rangeValues(Number(parts[p + 1]), Number(parts[p + 2]))
                          nodes.push(
                            <select key={`v${p}`} className="input gd-val" value={c.values[vi]} onChange={(e) => setChosen((l2) => l2.map((x, j) => (j === i ? { ...x, values: x.values.map((v, q2) => (q2 === vi ? Number(e.target.value) : v)) } : x)))}>
                              {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                            </select>
                          )
                        }
                      }
                      return <div key={li}>{nodes}</div>
                    })}
                  </span>
                  </>)}
                </div>
                  )
                })
              )}

            </>
          )}
        </>
      )}

      {tab === 'text' && (
        <>
          <div className="muted small">The item as the game copies it (Ctrl+C). You can change any line.</div>
          <textarea className="input mono gd-text" rows={14} value={raw} onChange={(e) => setRaw(e.target.value)} spellCheck={false} />
        </>
      )}

      {check && current.trim() && (
        <div className={`small ${check.ok ? (check.unknown?.length ? 'bad' : 'good') : 'bad'}`}>
          {!check.ok
            ? 'Path of Building cannot read this item yet (check the base type line).'
            : check.unknown?.length
              ? `Path of Building reads ${check.name}, but ignores: ${check.unknown.join('; ')}`
              : `Path of Building reads this as ${check.name}.`}
        </div>
      )}
      <div className="gd-actions">
        {text && <button className="btn small em-danger" onClick={() => onSave('')}>Clear slot</button>}
        <span className="grow" />
        <button className="btn small" onClick={onClose}>Cancel</button>
        <button className="btn small primary" disabled={!current.trim() || (check !== null && !check.ok)} onClick={() => onSave(current)}>Save to slot</button>
      </div>
    </GameDialog>
  )
}
