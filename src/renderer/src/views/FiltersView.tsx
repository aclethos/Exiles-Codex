import { useState } from 'react'
import { ago, useLoad } from '../lib'
import { Empty, Notice, Section } from '../components/Ui'
import FolderList, { type RowExtras } from '../components/FolderList'
import { NEVERSINK_STYLES, type FilterFolders, type FilterSummary, type LadderEntry, type NeverSinkStyle } from '../../../shared/types'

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

export default function FiltersView() {
  // Also re-read on opening the overlay, in case a file change was missed.
  const list = useLoad(() => window.poe.filters.list(), ['filters:changed', 'overlay:shown'])
  const online = useLoad(() => window.poe.filters.online(), ['filters:changed', 'overlay:shown'])
  const folders = useLoad(() => window.poe.filters.folders(), ['filters:changed'])
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [newName, setNewName] = useState<string | null>(null)
  const [onlineOpen, setOnlineOpen] = useState(() => localStorage.getItem('filters.onlineOpen') === '1')

  const open = async (file: string, isOnline = false) => {
    const r = await window.poe.filters.open(file, isOnline)
    if (!r.ok) setMsg({ kind: 'error', text: r.error })
  }
  const f = folders.data ?? { local: { folders: [], assign: {} }, online: { folders: [], assign: {} } }
  const saveFolders = async (next: FilterFolders) => {
    folders.setData(next) // show it at once; the saved copy comes back below
    const r = await window.poe.filters.setFolders(next)
    if (r.ok) folders.setData(r.data)
    else setMsg({ kind: 'error', text: r.error })
  }

  const activeLocal = list.data?.find((x) => x.active)
  const activeOnline = online.data?.find((x) => x.active)

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Section title="Currently Used">
        {activeLocal ? (
          <ul className="list">
            <li className="list-item current-filter" onClick={() => open(activeLocal.file)}>
              <span className="good">●</span>
              <div className="list-main grow">
                <span className="item-name">{activeLocal.file.replace(/\.filter$/i, '')}</span>
                <span className="muted">Your file · {Math.round(activeLocal.size / 1024)} KB · changed {ago(activeLocal.mtime)}</span>
              </div>
              <button className="btn tiny primary" onClick={(e) => (e.stopPropagation(), open(activeLocal.file))}>Edit</button>
            </li>
          </ul>
        ) : activeOnline ? (
          <ul className="list">
            <li className="list-item current-filter" onClick={() => open(activeOnline.id, true)}>
              <span className="good">●</span>
              <div className="list-main grow">
                <span className="item-name">{activeOnline.name}</span>
                <span className="muted">Followed online{activeOnline.version ? ` · v${activeOnline.version}` : ''}</span>
              </div>
              <button className="btn tiny primary" onClick={(e) => (e.stopPropagation(), open(activeOnline.id, true))}>Open</button>
            </li>
          </ul>
        ) : (
          <Empty>The game isn't using a filter from this folder. Pick one in game under Options &gt; Game &gt; Item Filter.</Empty>
        )}
      </Section>

      <Section
        title="My Filters"
        right={
          <>
            <button className="btn small" onClick={() => window.poe.filters.openFolder()}>Folder</button>
            <button className="btn small" onClick={() => setNewName('My filter')}>New</button>
          </>
        }
      >
        {newName != null && (
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await window.poe.filters.create(newName.trim().replace(/\.filter$/i, '') + '.filter', STARTER)
              if (!r.ok) return setMsg({ kind: 'error', text: r.error })
              setNewName(null)
              open(r.data.file)
            }}
          >
            <input className="input" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNewName(null)} />
            <button className="btn tiny primary" disabled={!newName.trim()}>Create</button>
            <button type="button" className="btn tiny" onClick={() => setNewName(null)}>Cancel</button>
          </form>
        )}
        {list.error && <Notice kind="error">{list.error}</Notice>}
        <FolderList
          items={list.data ?? []}
          keyOf={(x) => x.file}
          set={f.local}
          onChange={(local) => saveFolders({ ...f, local })}
          storeKey="filters.openFolders"
          scope="local"
          empty={list.data && <li className="empty">No .filter files yet. Get NeverSink's below, or press New.</li>}
          row={(x, ex) => <LocalRow key={x.file} f={x} ex={ex} onOpen={() => open(x.file)} onDeleted={list.reload} />}
        />
      </Section>

      <section className="section">
        <button className={`section-head toggle-head ${onlineOpen ? 'open' : ''}`} onClick={() => (setOnlineOpen(!onlineOpen), localStorage.setItem('filters.onlineOpen', onlineOpen ? '0' : '1'))}>
          <h2>
            <span className="caret">{onlineOpen ? '▾' : '▸'}</span> Followed Online
          </h2>
          <span className="muted small">{online.data ? `${online.data.length} filter${online.data.length === 1 ? '' : 's'}` : ''}</span>
        </button>
        {onlineOpen && (
          <>
            <div className="muted small para">Filters you follow on pathofexile.com. The game downloads them; open one to look, or save a copy to edit.</div>
            <FolderList
              items={online.data ?? []}
              keyOf={(x) => x.id}
              set={f.online}
              onChange={(o) => saveFolders({ ...f, online: o })}
              storeKey="filters.openOnlineFolders"
              scope="online"
              empty={online.data && <li className="empty">None yet. Follow a filter from the list below.</li>}
              row={(x, ex) => (
                <li key={x.id} className="list-item" onClick={() => open(x.id, true)} {...ex.drag}>
                  <div className="list-main grow">
                    <span className="item-name">
                      {x.name}
                      {x.active && <span className="good small"> ● in use</span>}
                    </span>
                    <span className="muted">
                      {x.version ? `v${x.version} · ` : ''}
                      {x.updated ? `updated ${ago(Date.parse(x.updated))}` : ''}
                    </span>
                  </div>
                  <button className="btn tiny" onClick={(e) => (e.stopPropagation(), open(x.id, true))}>Open</button>
                  {ex.menu}
                </li>
              )}
            />
          </>
        )}
      </section>

      <Popular onDone={(text, file) => { setMsg({ kind: 'info', text }); list.reload(); if (file) open(file) }} onError={(t) => setMsg({ kind: 'error', text: t })} />
    </>
  )
}

function LocalRow({ f, ex, onOpen, onDeleted }: { f: FilterSummary; ex: RowExtras; onOpen: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="list-item" onClick={onOpen} {...ex.drag}>
      <div className="list-main grow">
        <span className="item-name">
          {f.file.replace(/\.filter$/i, '')}
          {f.active && <span className="good small"> ● in use</span>}
        </span>
        <span className="muted">
          {Math.round(f.size / 1024)} KB · changed {ago(f.mtime)}
        </span>
      </div>
      <button className="btn tiny" onClick={(e) => (e.stopPropagation(), onOpen())}>Edit</button>
      {ex.menu}
      {confirm ? (
        <span className="del-ask" onClick={(e) => e.stopPropagation()}>
          Delete?
          <button className="btn tiny danger" onClick={async () => { await window.poe.filters.remove(f.file); setConfirm(false); onDeleted() }}>Yes</button>
          <button className="btn tiny" onClick={() => setConfirm(false)}>No</button>
        </span>
      ) : (
        <button className="del-btn" title="Delete (goes to the Recycle Bin)" onClick={(e) => (e.stopPropagation(), setConfirm(true))}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
            <path fill="none" stroke="currentColor" strokeWidth="1.7" d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" />
          </svg>
        </button>
      )}
    </li>
  )
}

function Popular({ onDone, onError }: { onDone: (msg: string, file?: string) => void; onError: (m: string) => void }) {
  const ladder = useLoad(() => window.poe.filters.ladder())
  const [style, setStyle] = useState<NeverSinkStyle>(() => (localStorage.getItem('filters.nsStyle') as NeverSinkStyle) || 'Default')
  const [busy, setBusy] = useState<string | null>(null)
  const [exists, setExists] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  async function get(row: LadderEntry, overwrite = false) {
    setBusy(row.name)
    const r = await window.poe.filters.getNeverSink(row.neversink!, style, overwrite)
    setBusy(null)
    if (!r.ok) return onError(r.error)
    if ('exists' in r.data) return setExists(row.name)
    setExists(null)
    onDone(`Saved ${r.data.file}${r.data.version ? ` (version ${r.data.version})` : ''}. Pick it in game under Options > Game > Item Filter.`, r.data.file)
  }

  const rows = (ladder.data ?? []).slice(0, all ? 60 : 15)
  return (
    <Section
      title="Popular Filters"
      right={
        <label className="small muted">
          NeverSink style{' '}
          <select className="input small" value={style} onChange={(e) => (setStyle(e.target.value as NeverSinkStyle), localStorage.setItem('filters.nsStyle', e.target.value))}>
            {NEVERSINK_STYLES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      }
    >
      <div className="muted small para">
        From pathofexile.com. NeverSink's filters download straight into your filter folder (from his public GitHub). Other filters: press Follow, follow it on the website, and it shows up under Followed Online.
      </div>
      {ladder.loading && <Empty>Loading the list…</Empty>}
      {ladder.error && <Notice kind="error">{ladder.error}</Notice>}
      <ul className="list">
        {rows.map((r) => (
          <li key={r.url} className="list-item ladder-row">
            <span className="rank">{r.rank}</span>
            <div className="list-main grow">
              <span className="item-name">{r.name}</span>
              <span className="muted">
                {r.author.replace(/#\d+$/, '')} · {r.followers.toLocaleString()} followers · {r.version}
              </span>
            </div>
            {r.neversink &&
              (exists === r.name ? (
                <span className="del-ask">
                  Replace yours?
                  <button className="btn tiny danger" onClick={() => get(r, true)}>Yes</button>
                  <button className="btn tiny" onClick={() => setExists(null)}>No</button>
                </span>
              ) : (
                <button className="btn tiny primary" disabled={busy != null} onClick={() => get(r)}>
                  {busy === r.name ? 'Downloading…' : 'Get'}
                </button>
              ))}
            <button className="btn tiny" title="Open its page on pathofexile.com" onClick={() => window.poe.filters.openUrl(r.url)}>Follow</button>
          </li>
        ))}
      </ul>
      {(ladder.data?.length ?? 0) > 15 && (
        <button className="btn tiny" onClick={() => setAll((a) => !a)}>{all ? 'Show fewer' : 'Show more'}</button>
      )}
    </Section>
  )
}
