import { useState, type ReactNode } from 'react'
import { ago, useLoad } from '../lib'
import FolderList, { type RowExtras } from '../components/FolderList'
import GameSelect from '../components/GameSelect'
import { ItemLabel } from '../filter/Label'
import { NEVERSINK_LEVELS, NEVERSINK_STYLES, type FilterFolders, type FilterSample, type FilterSummary, type LadderEntry, type NeverSinkStyle, type OnlineFilterSummary } from '../../../shared/types'

const STARTER = `# My item filter
# Rules are checked from the top; the first one that matches an item decides how it looks.

Show # Valuable currency
\tClass == "Stackable Currency"
\tBaseType == "Divine Orb" "Mirror of Kalandra"
\tSetFontSize 45
\tSetTextColor 255 0 0 255
\tSetBorderColor 255 0 0 255
\tSetBackgroundColor 255 255 255 255
\tPlayEffect Red
\tMinimapIcon 0 Red Star
\tPlayAlertSound 6 300

Show # Everything else
`

type Say = (kind: 'info' | 'error', text: string) => void
const levelName = (key: string): string => NEVERSINK_LEVELS.find(([k]) => k === key)?.[1] ?? key
const styleOf = (s: string): NeverSinkStyle => NEVERSINK_STYLES.find((x) => x.toLowerCase() === s.toLowerCase()) ?? 'Default'

/** File names as people would say them: NeverSink's own are long and in capitals. */
function nice(file: string): string {
  const name = file.replace(/\.filter$/i, '')
  const m = name.match(/^NeverSink's filter 2 - (\d-[A-Z-]+)(?: \((\w+)\))?$/)
  return m ? `NeverSink ${levelName(m[1])}${m[2] ? `, ${styleOf(m[2])}` : ''}` : name
}

/** The Filters tab: a page of the game's logbook, one paper strip per filter. */
export default function FiltersView() {
  // Also re-read on opening the overlay, in case a file change was missed.
  const list = useLoad(() => window.poe.filters.list(), ['filters:changed', 'overlay:shown'])
  const online = useLoad(() => window.poe.filters.online(), ['filters:changed', 'overlay:shown'])
  const folders = useLoad(() => window.poe.filters.folders(), ['filters:changed'])
  const ladder = useLoad(() => window.poe.filters.ladder())
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [newName, setNewName] = useState<string | null>(null)
  const [onlineOpen, setOnlineOpen] = useState(() => localStorage.getItem('filters.onlineOpen') !== '0')
  const [search, setSearch] = useState('')
  const [all, setAll] = useState(false)

  const say: Say = (kind, text) => setMsg({ kind, text })
  const open = async (file: string, isOnline = false) => {
    const r = await window.poe.filters.open(file, isOnline)
    if (!r.ok) say('error', r.error)
  }
  const f = folders.data ?? { local: { folders: [], assign: {} }, online: { folders: [], assign: {} } }
  const saveFolders = async (next: FilterFolders) => {
    folders.setData(next) // show it at once; the saved copy comes back below
    const r = await window.poe.filters.setFolders(next)
    if (r.ok) folders.setData(r.data)
    else say('error', r.error)
  }

  const q = search.trim().toLowerCase()
  const hit = (...text: string[]) => text.some((t) => t.toLowerCase().includes(q))
  const mine = (list.data ?? []).filter((x) => hit(x.file, nice(x.file)))
  const followed = (online.data ?? []).filter((x) => hit(x.name))
  const others = (ladder.data ?? []).filter((x) => !x.neversink && hit(x.name, x.author))
  const localRow = (x: FilterSummary, ex?: RowExtras) => <LocalRow key={x.file} f={x} ex={ex} onOpen={() => open(x.file)} onDeleted={list.reload} say={say} />
  const onlineRow = (x: OnlineFilterSummary, ex?: RowExtras) => (
    <Strip key={x.id} sample={x.sample} name={x.name} active={x.active} meta={[x.version && `v${x.version}`, x.updated && `updated ${ago(Date.parse(x.updated))}`]} ex={ex} onOpen={() => open(x.id, true)}>
      {ex?.menu}
    </Strip>
  )

  return (
    <div className="bk book">
      <h2 className="bk-title">Filters</h2>
      <div className="bk-page">
        {msg && <div className={`notice${msg.kind === 'error' ? ' notice-error' : ''}`}>{msg.text}</div>}

        {!q && <InUse local={list.data?.find((x) => x.active)} followed={online.data?.find((x) => x.active)} ready={Boolean(list.data && online.data)} open={open} say={say} />}

        {(!q || mine.length > 0) && (
          <h5>
            My filters
            <span className="grow" />
            {!q && <button className="btn tiny" title="Open the folder the game reads filters from" onClick={() => window.poe.filters.openFolder()}>Open folder</button>}
            {!q && <button className="btn tiny" onClick={() => setNewName('My filter')}>New filter</button>}
          </h5>
        )}
        {newName != null && (
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await window.poe.filters.create(newName.trim().replace(/\.filter$/i, '') + '.filter', STARTER)
              if (!r.ok) return say('error', r.error)
              setNewName(null)
              open(r.data.file)
            }}
          >
            <input className="input" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNewName(null)} />
            <button className="btn tiny primary" disabled={!newName.trim()}>Create</button>
            <button type="button" className="btn tiny" onClick={() => setNewName(null)}>Cancel</button>
          </form>
        )}
        {list.error && <div className="notice notice-error">{list.error}</div>}
        {q ? (
          <ul>{mine.map((x) => localRow(x))}</ul>
        ) : (
          <FolderList
            items={list.data ?? []}
            keyOf={(x) => x.file}
            set={f.local}
            onChange={(local) => saveFolders({ ...f, local })}
            storeKey="filters.openFolders"
            scope="local"
            empty={list.data && <li className="empty">No filters yet. Get NeverSink's below, or press New filter.</li>}
            row={localRow}
          />
        )}

        {(!q || followed.length > 0) && (
          <h5>
            Followed online
            <span className="grow" />
            {!q && (
              <button className="btn tiny" aria-expanded={onlineOpen} onClick={() => (setOnlineOpen(!onlineOpen), localStorage.setItem('filters.onlineOpen', onlineOpen ? '0' : '1'))}>
                {onlineOpen ? 'Hide' : `Show ${online.data?.length ?? ''}`}
              </button>
            )}
          </h5>
        )}
        {q ? (
          <ul>{followed.map((x) => onlineRow(x))}</ul>
        ) : (
          onlineOpen && (
            <FolderList
              items={online.data ?? []}
              keyOf={(x) => x.id}
              set={f.online}
              onChange={(o) => saveFolders({ ...f, online: o })}
              storeKey="filters.openOnlineFolders"
              scope="online"
              empty={online.data && <li className="empty">None yet. Follow one from the list below, and the game downloads it for you.</li>}
              row={onlineRow}
            />
          )
        )}

        {(!q || hit('NeverSink')) && <NeverSink ladder={ladder.data ?? undefined} say={say} onSaved={(file) => (list.reload(), open(file))} />}

        {(!q || others.length > 0) && <h5>Other authors</h5>}
        {!q && <div className="muted small">Press Follow, then follow it on the website. The game downloads it and it appears under Followed online.</div>}
        {ladder.loading && <div className="empty">Loading the list…</div>}
        {ladder.error && <div className="notice notice-error">{ladder.error}</div>}
        <ul>
          {others.slice(0, all || q ? 60 : 5).map((r) => (
            <li key={r.url} className="bk-strip fixed">
              <span className="bk-rank" title="Rank by followers">{r.rank}</span>
              <button className="btn tiny" title="Open its page on pathofexile.com" onClick={() => window.poe.filters.openUrl(r.url)}>Follow</button>
              <Name name={r.name} meta={[r.author.replace(/#\d+$/, ''), `${r.followers.toLocaleString()} followers`]} />
            </li>
          ))}
        </ul>
        {!q && others.length > 5 && <button className="btn tiny" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show more'}</button>}
        {q && !mine.length && !followed.length && !others.length && !hit('NeverSink') && <div className="empty">No filter called “{search.trim()}”.</div>}
      </div>
      <input className="input bk-find" placeholder="Search filters" value={search} onChange={(e) => setSearch(e.target.value)} />
    </div>
  )
}

const Labels = ({ sample }: { sample: FilterSample[] }) => (
  <>
    {sample.map((s) => (
      <ItemLabel key={s.text} style={s.style} text={s.text} hidden={s.style.vis === 'Hide'} beam={false} />
    ))}
  </>
)

const Name = ({ name, meta, active }: { name: string; meta: (string | false | undefined)[]; active?: boolean }) => (
  <span className="bk-name">
    <b title={name}>{name}</b>
    <small>
      {active && <span className="good">in use · </span>}
      {meta.filter(Boolean).join(' · ')}
    </small>
  </span>
)

function Strip({ sample, name, active, meta, ex, onOpen, children }: { sample: FilterSample[]; name: string; active: boolean; meta: (string | false | undefined)[]; ex?: RowExtras; onOpen: () => void; children?: ReactNode }) {
  return (
    <li className="bk-strip" title="Open it in the filter editor" onClick={onOpen} {...ex?.drag}>
      <Labels sample={sample.slice(0, 2)} />
      <Name name={name} meta={meta} active={active} />
      {children}
    </li>
  )
}

function LocalRow({ f, ex, onOpen, onDeleted, say }: { f: FilterSummary; ex?: RowExtras; onOpen: () => void; onDeleted: () => void; say: Say }) {
  const [confirm, setConfirm] = useState(false)
  const remove = async () => {
    const r = await window.poe.filters.remove(f.file)
    setConfirm(false)
    if (!r.ok) return say('error', r.error)
    onDeleted()
  }
  return (
    <Strip sample={confirm ? [] : f.sample} name={nice(f.file)} active={f.active} meta={[`changed ${ago(f.mtime)}`]} ex={ex} onOpen={onOpen}>
      {confirm ? (
        <span className="del-ask" onClick={(e) => e.stopPropagation()}>
          Delete?
          <button className="btn tiny danger" onClick={remove}>Yes</button>
          <button className="btn tiny" onClick={() => setConfirm(false)}>No</button>
        </span>
      ) : (
        <>
          {ex?.menu}
          <button className="del-btn" title="Delete (goes to the Recycle Bin)" onClick={(e) => (e.stopPropagation(), setConfirm(true))}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path fill="none" stroke="currentColor" strokeWidth="1.7" d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" />
            </svg>
          </button>
        </>
      )}
    </Strip>
  )
}

/** The filter the game has picked, on the gold strip. */
function InUse({ local, followed, ready, open, say }: { local?: FilterSummary; followed?: OnlineFilterSummary; ready: boolean; open: (file: string, online?: boolean) => void; say: Say }) {
  const x = local ?? followed
  if (!x)
    return ready ? (
      <div className="bk-card gold">
        <div><b>No filter in use</b></div>
        <div>Pick one in game under Options &gt; Game &gt; Item Filter.</div>
      </div>
    ) : null
  const ns = local?.neversink
  // Only says so: the file may hold the player's own changes, which a download would replace.
  async function check() {
    const r = await window.poe.filters.neverSinkVersion(ns!.level)
    if (!r.ok) return say('error', r.error)
    const now = r.data
    if (now === ns!.version) return say('info', `Up to date: ${now} is NeverSink's newest version.`)
    say('info', `NeverSink's newest version is ${now}; yours is ${ns!.version}. Download it below. If you've changed your filter, save a copy under another name first.`)
  }
  return (
    <div className="bk-card gold">
      <div>
        <Labels sample={x.sample} />
        <b>In use now</b>
      </div>
      <div>
        <button className="btn primary" onClick={() => (local ? open(local.file) : open(followed!.id, true))}>{local ? 'Edit' : 'Open'}</button>
        {ns && <button className="btn" onClick={check}>Check for update</button>}
        {!local && <small>Followed online{followed!.version ? `, v${followed!.version}` : ''}</small>}
        <b title={local?.file ?? followed!.name}>{local ? nice(local.file) : followed!.name}</b>
      </div>
    </div>
  )
}

function NeverSink({ ladder, say, onSaved }: { ladder?: LadderEntry[]; say: Say; onSaved: (file: string) => void }) {
  const [style, setStyle] = useState<NeverSinkStyle>(() => styleOf(localStorage.getItem('filters.nsStyle') ?? ''))
  const [level, setLevel] = useState(() => Math.min(NEVERSINK_LEVELS.length - 1, Number(localStorage.getItem('filters.nsLevel') ?? 2) || 0))
  const [busy, setBusy] = useState(false)
  const [exists, setExists] = useState(false)

  const page = ladder?.find((l) => l.neversink === NEVERSINK_LEVELS[level][0])?.url

  async function get(overwrite = false) {
    setBusy(true)
    const r = await window.poe.filters.getNeverSink(NEVERSINK_LEVELS[level][0], style, overwrite)
    setBusy(false)
    if (!r.ok) return say('error', r.error)
    if ('exists' in r.data) return setExists(true)
    setExists(false)
    say('info', `Saved ${nice(r.data.file)}${r.data.version ? ` (version ${r.data.version})` : ''}. Pick it in game under Options > Game > Item Filter.`)
    onSaved(r.data.file)
  }

  return (
    <>
      <h5>
        Get NeverSink
        <span className="grow" />
        <small>More squares hide more items</small>
      </h5>
      <div className="bk-card plain">
        <div>
          <span className="bk-squares" role="group" aria-label="Strictness">
            {NEVERSINK_LEVELS.map(([key, name], i) => (
              <button
                key={key}
                className={i > level ? 'no' : ''}
                aria-pressed={i === level}
                title={name}
                onClick={() => {
                  setLevel(i)
                  setExists(false)
                  localStorage.setItem('filters.nsLevel', String(i))
                }}
              >
                {i > level ? '' : <span>{i + 1}</span>}
              </button>
            ))}
          </span>
          <b>{NEVERSINK_LEVELS[level][1]}</b>
        </div>
        <div>
          {exists ? (
            <span className="del-ask">
              You already have this one. Replace it?
              <button className="btn tiny danger" disabled={busy} onClick={() => get(true)}>Yes</button>
              <button className="btn tiny" onClick={() => setExists(false)}>No</button>
            </span>
          ) : (
            <>
              <GameSelect
                value={style}
                title="Colours and sounds"
                placeholder="Style"
                groups={[{ label: '', options: NEVERSINK_STYLES.map((s) => ({ value: s, label: s.replace(/([a-z])([A-Z])/g, '$1 $2') + (s === 'Default' ? ' style' : '') })) }]}
                onChange={(v) => {
                  setStyle(v as NeverSinkStyle)
                  localStorage.setItem('filters.nsStyle', v)
                }}
              />
              <span className="grow" />
              {page && <button className="btn" title="Open its page on pathofexile.com, to follow it there instead" onClick={() => window.poe.filters.openUrl(page)}>Follow</button>}
              <button className="btn primary" disabled={busy} onClick={() => get()}>{busy ? 'Downloading…' : 'Download'}</button>
            </>
          )}
        </div>
      </div>
    </>
  )
}
