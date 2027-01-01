// Play tab, Search Builder: pick mods to want or avoid, and copy a short text for the game's own
// search box (stash, vendors, relic locker). The text itself is made in shared/searchText.ts.
import { useMemo, useState } from 'react'
import { useLoad } from '../lib'
import GameDialog from '../components/GameDialog'
import GameSelect from '../components/GameSelect'
import { Notice, Section } from '../components/Ui'
import { GROUP_ORDER, RARITIES, SEARCH_LIMIT, SUBS, groupOf, isTotal, modsFor, pieceFor, searchText, type SavedSearch, type Search, type SearchData, type SearchKind, type SearchMod } from '../../../shared/searchText'
import wayIcon from '../assets/game/search/way.webp'
import tabIcon from '../assets/game/search/tab.webp'
import gearIcon from '../assets/game/search/gear.webp'
import relicIcon from '../assets/game/search/relic.webp'

const KINDS: Record<SearchKind, { name: string; icon: string; any: string }> = {
  way: { name: 'Waystones', icon: wayIcon, any: 'Any tier' },
  tab: { name: 'Tablets', icon: tabIcon, any: 'Any tablet' },
  gear: { name: 'Vendor', icon: gearIcon, any: 'Any item' },
  relic: { name: 'Relics', icon: relicIcon, any: 'Any relic' }
}
const blank = (kind: SearchKind): Search => ({ kind, sub: '', rarity: '', pick: {}, min: {}, all: false })
const show = (line: string) => line.replace(/#/g, 'X')

function summary(s: Search): string {
  const n = (how: string) => Object.values(s.pick).filter((v) => v === how).length
  const sub = SUBS[s.kind].find((x) => x[0] === s.sub)?.[1]
  return [KINDS[s.kind].name, sub, [n('want') && `${n('want')} wanted`, n('avoid') && `${n('avoid')} avoided`].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
}

export function SearchSection() {
  const data = useLoad(() => window.poe.search.mods())
  const settings = useLoad(() => window.poe.settings.get(), ['settings:changed'])
  const [open, setOpen] = useState<SavedSearch | null>(null)
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const saved = settings.data?.searches ?? []

  const copy = async (s: Search) => {
    const r = data.data && (await window.poe.game.copy(searchText(s, data.data)))
    if (r) setMsg(r.ok ? { kind: 'info', text: 'Copied. Click the search box in game and press Ctrl+V.' } : { kind: 'error', text: r.error })
  }
  const store = async (searches: SavedSearch[]) => {
    const r = await window.poe.settings.update({ searches })
    if (r.ok) settings.setData(r.data)
    else setMsg({ kind: 'error', text: r.error })
    return r.ok
  }
  const start = (s: Partial<SavedSearch> = {}) => {
    setMsg(null)
    setOpen({ ...blank('way'), id: '', name: '', ...s })
  }
  const warned = async () => {
    // the warning list is edited further down this tab, so read it fresh
    const r = await window.poe.settings.get()
    if (r.ok) start({ pick: Object.fromEntries(r.data.dangerMods.map((m) => [m, 'avoid' as const])) })
  }

  return (
    <Section title="Search Builder">
      <p className="muted sr-intro">Makes a short text for the game's search box, to light up the items you want. Press Copy, click the search box in game, then press Ctrl+V.</p>
      {saved.map((s) => (
        <div key={s.id} className="sr-saved">
          <span className="sr-slot">
            <img src={KINDS[s.kind].icon} alt="" />
          </span>
          <div className="grow">
            <b className="ellipsis">{s.name}</b>
            <span className="muted">{summary(s)}</span>
          </div>
          <button className="btn small primary" disabled={!data.data} onClick={() => copy(s)}>
            Copy
          </button>
          <button className="btn small" disabled={!data.data} onClick={() => start(s)}>
            Edit
          </button>
        </div>
      ))}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="sr-foot">
        <button className="btn primary" disabled={!data.data} onClick={() => start()}>
          New search
        </button>
        <button className="btn" disabled={!data.data || !settings.data?.dangerMods.length} title="Uses the waystone mods you warn about, under Over the Game" onClick={warned}>
          Avoid my warned mods
        </button>
      </div>
      {open && data.data && (
        <Builder
          key={open.id}
          data={data.data}
          from={open}
          onClose={() => setOpen(null)}
          onCopy={copy}
          onSave={async (s) => {
            const next = s.id ? saved.map((x) => (x.id === s.id ? s : x)) : [...saved, { ...s, id: String(Date.now()) }]
            if (await store(next)) setOpen(null)
          }}
          onRemove={async () => {
            if (await store(saved.filter((x) => x.id !== open.id))) setOpen(null)
          }}
        />
      )}
    </Section>
  )
}

function Builder({ data, from, onClose, onCopy, onSave, onRemove }: { data: SearchData; from: SavedSearch; onClose: () => void; onCopy: (s: Search) => void; onSave: (s: SavedSearch) => void; onRemove: () => void }) {
  // Each kind keeps its own picks while the window is open.
  const [drafts, setDrafts] = useState<Record<SearchKind, Search>>({ way: blank('way'), tab: blank('tab'), gear: blank('gear'), relic: blank('relic'), [from.kind]: from })
  const [kind, setKind] = useState(from.kind)
  const [find, setFind] = useState('')
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const [name, setName] = useState<string | null>(null)
  const [copied, setCopied] = useState('') // the text that was copied last
  const s = drafts[kind]
  const set = (patch: Partial<Search>) => setDrafts({ ...drafts, [kind]: { ...s, ...patch } })

  const mods = useMemo(() => modsFor(data, kind, s.sub), [data, kind, s.sub])
  const text = useMemo(() => searchText(s, data), [s, data])
  // Only mods the chosen type can have: the text already leaves the other types out.
  const also = useMemo(() => {
    const here = new Set(mods.map((m) => m.t))
    return Object.fromEntries(Object.keys(s.pick).map((l) => [l, pieceFor(l, kind, data).also.filter((x) => here.has(x))]))
  }, [s.pick, kind, data, mods])

  // Picks outside the list stay visible: your own warning texts, and mods a game update removed.
  const known = new Set(mods.map((m) => m.t))
  const extra: SearchMod[] = Object.keys(s.pick).filter((l) => !known.has(l)).map((t) => ({ t }))
  const wantedText = find.trim().toLowerCase()
  const groups = new Map<string, SearchMod[]>(extra.length ? [['Your own', extra]] : [])
  for (const m of mods) {
    const g = groupOf(kind, m, s.sub)
    groups.set(g, [...(groups.get(g) ?? []), m])
  }
  const order = ['Your own', ...GROUP_ORDER[kind]].filter((g) => groups.has(g))
  const matches = (m: SearchMod) => !wantedText || show(m.t).toLowerCase().includes(wantedText)

  const narrow = (sub: string) => {
    const left = new Set(modsFor(data, kind, sub).map((m) => m.t))
    const listed = new Set(data[kind].mods.map((m) => m.t))
    set({ sub, pick: Object.fromEntries(Object.entries(s.pick).filter(([l]) => left.has(l) || !listed.has(l))) })
  }
  const choose = (line: string, how: 'want' | 'avoid') => {
    const pick = { ...s.pick }
    if (pick[line] === how) delete pick[line]
    else pick[line] = how
    set({ pick })
  }
  const setMin = (line: string, v: string) => {
    const min = { ...s.min }
    const n = Number(v.replace(/\D/g, '').slice(0, 4))
    if (n) min[line] = n
    else delete min[line]
    set({ min })
  }
  const save = () => {
    const n = (name ?? '').trim()
    // Edited into another kind, it is a new search: the old one stays.
    if (n) onSave({ ...s, id: kind === from.kind ? from.id : '', name: n })
  }

  return (
    <GameDialog title="Search Builder" width={616} onClose={onClose}>
      <div className="sr-kinds">
        {(Object.keys(KINDS) as SearchKind[]).map((k) => (
          <button key={k} className={k === kind ? 'on' : ''} data-autofocus={k === kind || undefined} onClick={() => (setKind(k), setFind(''))}>
            <span className="sr-slot">
              <img src={KINDS[k].icon} alt="" />
            </span>
            {KINDS[k].name}
          </button>
        ))}
      </div>
      <div className="sr-bar">
        <GameSelect value={s.sub} placeholder={KINDS[kind].any} empty={KINDS[kind].any} groups={[{ label: '', options: SUBS[kind].map(([value, label]) => ({ value, label })) }]} onChange={narrow} />
        {kind === 'gear' && <GameSelect value={s.rarity ?? ''} placeholder="Any rarity" empty="Any rarity" groups={[{ label: '', options: RARITIES.map(([value, label]) => ({ value, label })) }]} onChange={(rarity) => set({ rarity })} />}
        <input className="input grow" placeholder="Search mods" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <div className="sr-list">
        {order.map((g) => {
          const list = groups.get(g)!.filter(matches)
          if (!list.length) return null
          const picked = groups.get(g)!.filter((m) => s.pick[m.t]).length
          const id = `${kind} ${g}`
          const isOpen = Boolean(wantedText) || !folded[id]
          return (
            <div key={g} className="gs-group">
              <button className={`gs-group-head${isOpen ? ' open' : ''}`} aria-expanded={isOpen} title={isOpen ? 'Collapse' : 'Expand'} onClick={() => setFolded({ ...folded, [id]: !folded[id] })}>
                <span className="gs-group-name">{g}</span>
                <span className="gs-count">{picked ? `${picked} picked` : list.length}</span>
                <span className="gs-fold" />
              </button>
              {isOpen &&
                list.map((m) => {
                  const how = s.pick[m.t]
                  return (
                    <div key={m.t} className={`gs-opt in sr-mod${how ? ' on' : ''}`}>
                      <span>
                        {show(m.t)}
                        {how && also[m.t]?.length > 0 && (
                          <span className="gs-note" title={also[m.t].map(show).join('\n')}>
                            Also finds: {show(also[m.t][0])}
                            {also[m.t].length > 1 && ` and ${also[m.t].length - 1} more`}
                          </span>
                        )}
                      </span>
                      {how === 'want' && m.max && m.max > 1 && (
                        <label className="sr-min" title={isTotal(m.t) ? "The waystone's total" : `One mod rolls up to ${m.max}`}>
                          at least
                          <input className="input small" inputMode="numeric" placeholder="any" value={s.min[m.t] ?? ''} onChange={(e) => setMin(m.t, e.target.value)} />
                        </label>
                      )}
                      <button className={`sr-pick want${how === 'want' ? ' on' : ''}`} aria-pressed={how === 'want'} onClick={() => choose(m.t, 'want')}>
                        Want
                      </button>
                      <button className={`sr-pick avoid${how === 'avoid' ? ' on' : ''}`} aria-pressed={how === 'avoid'} onClick={() => choose(m.t, 'avoid')}>
                        Avoid
                      </button>
                    </div>
                  )
                })}
            </div>
          )
        })}
        {!order.some((g) => groups.get(g)!.some(matches)) && <p className="muted sr-none">No mod has that text.</p>}
      </div>
      <label className="sr-all">
        <input type="checkbox" checked={s.all} onChange={(e) => set({ all: e.target.checked })} />
        Must have every wanted mod
      </label>
      <div className="sr-out">
        <div className={text ? 'sr-text' : 'sr-text muted'}>{text || 'Pick a mod to start.'}</div>
        <div className="sr-meta">
          <span className={`grow${text.length > SEARCH_LIMIT ? ' bad' : ''}`}>
            {text.length} characters{text.length > SEARCH_LIMIT && `. The game's search box holds ${SEARCH_LIMIT}, so pick fewer mods`}
          </span>
          <button className="btn tiny" disabled={!text} onClick={() => set(blank(kind))}>
            Clear
          </button>
        </div>
      </div>
      {name === null ? (
        <div className="sr-foot">
          <button className="btn primary" disabled={!text} onClick={() => (onCopy(s), setCopied(text))}>
            {copied === text && text ? 'Copied' : 'Copy'}
          </button>
          <button className="btn" disabled={!text} onClick={() => setName(from.name || '')}>
            Save search
          </button>
          {from.id && (
            <button className="btn" onClick={onRemove}>
              Remove
            </button>
          )}
        </div>
      ) : (
        <div className="sr-foot">
          <input className="input grow" autoFocus maxLength={40} placeholder="Name this search" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          <button className="btn primary" disabled={!name.trim()} onClick={save}>
            Save
          </button>
          <button className="btn" onClick={() => setName(null)}>
            Cancel
          </button>
        </div>
      )}
    </GameDialog>
  )
}
