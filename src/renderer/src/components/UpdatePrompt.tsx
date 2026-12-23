// When the overlay first opens, look for a newer release once and offer it in a window like the
// controller menu. "Not now" waits until the app is started again; Settings → Updates always works.
// If the check fails (offline, GitHub down) nothing pops up.
import { useEffect, useState } from 'react'
import GameDialog from './GameDialog'
import type { UpdateStatus } from '../../../shared/types'
import { APP_NAME } from '../../../shared/brand'

/** What's new, as plain text: the release's own headings and lists, without the install advice above them. */
function whatsNew(notes = ''): string {
  const from = notes.search(/^#{1,4} /m)
  return (from > 0 ? notes.slice(from) : notes)
    .replace(/^#{1,4} /gm, '')
    .replace(/^[-*] /gm, '• ')
    .replace(/\*\*|`/g, '')
    .trim()
}

export default function UpdatePrompt() {
  const [st, setSt] = useState<UpdateStatus | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const off = window.poe.on('update:status', (s) => setSt(s as UpdateStatus))
    void window.poe.update.check().then((r) => {
      if (!r.ok || r.data.state !== 'available') return
      setSt(r.data)
      setOpen(true)
    })
    return off
  }, [])

  if (!open || !st) return null
  const close = () => setOpen(false)
  const installs = st.kind === 'installed'
  const working = st.state === 'downloading' || st.state === 'ready'
  const notes = whatsNew(st.notes)
  const update = async () => {
    const r = await window.poe.update.install()
    if (r.ok) setSt(r.data)
    // other copies open the release page in the browser, so this window is done
    if (!installs) close()
  }

  return (
    <GameDialog title="Update Available" onClose={close}>
      <div className="update-panel update-prompt">
        <span className="stat-label">
          {APP_NAME} {st.latest} is out. You have {st.current}.
        </span>
        {notes && <pre className="update-notes">{notes}</pre>}
        {working ? (
          <>
            <span className="muted small">
              {st.state === 'ready' ? `Installing; ${APP_NAME} restarts on its own.` : `Downloading… ${st.percent ?? 0}%. ${APP_NAME} restarts on its own when it's done.`}
            </span>
            <div className="update-bar">
              <div style={{ width: `${st.percent ?? 0}%` }} />
            </div>
          </>
        ) : (
          <>
            {st.state === 'error' && <span className="muted small err">The update didn't work: {st.error}</span>}
            {!installs && <span className="muted small">This copy can't update itself, so the download page opens in your browser.</span>}
            <div className="row update-choices">
              <button className="btn primary" data-autofocus onClick={update}>
                {!installs ? 'Download from GitHub' : st.state === 'error' ? 'Try again' : 'Update now'}
              </button>
              <button className="btn" onClick={close}>
                Not now
              </button>
            </div>
          </>
        )}
      </div>
    </GameDialog>
  )
}
