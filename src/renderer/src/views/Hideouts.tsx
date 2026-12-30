// Play tab, Hideouts: bring .hideout layouts from websites into the game's folder.
import { useEffect, useState, type DragEvent } from 'react'
import { useLoad } from '../lib'
import { Empty, Notice, Section } from '../components/Ui'
import type { HideoutImport, HideoutSummary, Result } from '../../../shared/types'

type Msg = { kind: 'info' | 'error'; text: string } | null

const SITES = [
  ['pathofhideouts', 'Path of Hideouts'],
  ['hideoutshowcase', 'Hideout Showcase']
] as const

const done = (h: HideoutImport, from = ''): Msg => ({
  kind: 'info',
  text: h.already ? `You already have this layout: "${h.name}".` : `Imported "${h.name}"${from}. It needs the ${h.base}.`
})

export function HideoutsSection() {
  const list = useLoad(() => window.poe.hideouts.list(), ['hideouts:changed', 'settings:changed'])
  const waiting = useLoad(() => window.poe.hideouts.waiting(), ['hideouts:changed', 'settings:changed'])
  const settings = useLoad(() => window.poe.settings.get())
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  const refresh = () => {
    list.reload()
    waiting.reload()
  }
  useEffect(
    () =>
      window.poe.on('hideouts:imported', (p) => {
        const r = p as HideoutImport & { error?: string }
        setMsg(r.error ? { kind: 'error', text: `From Downloads: ${r.error}` } : done(r, ' from Downloads'))
      }),
    []
  )

  const show = (r: Result<HideoutImport>, label = '') => {
    setMsg(r.ok ? done(r.data) : { kind: 'error', text: label + r.error })
    refresh()
    return r.ok
  }

  async function fetchUrl() {
    if (busy || !url.trim()) return
    setMsg(null)
    setBusy(true)
    const r = await window.poe.hideouts.importUrl(url)
    setBusy(false)
    if (show(r)) setUrl('')
  }

  async function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setOver(false)
    for (const f of [...e.dataTransfer.files]) show(await window.poe.hideouts.importData(f.name, new Uint8Array(await f.arrayBuffer())), `${f.name}: `)
  }

  return (
    <Section title="Hideouts">
      <div
        className={`drop-zone ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <div className="row wrap">
          <span className="muted small grow">Find a Path of Exile 2 layout, then paste its link here or drop its .hideout file.</span>
          {SITES.map(([id, name]) => (
            <button key={id} className="btn tiny" title="Opens in your browser" onClick={() => window.poe.hideouts.openSite(id)}>
              {name}
            </button>
          ))}
        </div>
        <div className="row">
          <input className="input grow" placeholder="Link to a hideout, or to its Download button" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && fetchUrl()} />
          <button className="btn" disabled={!url.trim() || busy} onClick={fetchUrl}>
            {busy ? 'Fetching…' : 'Fetch'}
          </button>
        </div>
        <label className="field inline" style={{ marginTop: 4 }}>
          <input
            type="checkbox"
            checked={Boolean(settings.data?.importHideouts)}
            onChange={async (e) => {
              const r = await window.poe.settings.update({ importHideouts: e.target.checked })
              if (r.ok) settings.setData(r.data)
            }}
          />
          <span className="muted small">Import .hideout files that land in Downloads</span>
        </label>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {(waiting.data ?? []).map((h) => (
        <div key={h.file} className="row hideout">
          <span className="grow ellipsis">
            {h.name} <span className="muted small">· in Downloads{h.error ? ` · ${h.error}` : ''}</span>
          </span>
          {!h.error && (
            <button className="btn tiny" onClick={async () => show(await window.poe.hideouts.importDownload(h.file))}>
              Import
            </button>
          )}
        </div>
      ))}
      {list.data?.length ? list.data.map((h) => <Layout key={h.file} h={h} onRemoved={refresh} />) : <Empty>No layouts yet.</Empty>}
      <p className="muted small">
        To use one: go to the hideout it needs, open the hideout menu beside your skill bar, press Import and pick the file. Importing replaces what you have placed there, so press Export first to keep it.
      </p>
    </Section>
  )
}

function Layout({ h, onRemoved }: { h: HideoutSummary; onRemoved: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <div className="hideout">
      <div className="row">
        <b className="grow ellipsis" title={h.file}>{h.name}</b>
        <button
          className="btn tiny"
          onBlur={() => setSure(false)}
          onClick={async () => {
            if (!sure) return setSure(true)
            await window.poe.hideouts.remove(h.file)
            onRemoved()
          }}
        >
          {sure ? 'Really delete?' : 'Delete'}
        </button>
      </div>
      {h.error ? (
        <div className="small muted">{h.error}</div>
      ) : (
        <details className="small">
          <summary>
            {h.base} · {h.total} decorations{h.music ? ` · music: ${h.music}` : ''}
          </summary>
          <ul className="hideout-parts muted">
            {h.decorations.map((d) => (
              <li key={d.name}>
                {d.count > 1 ? `${d.count}× ` : ''}
                {d.name}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
