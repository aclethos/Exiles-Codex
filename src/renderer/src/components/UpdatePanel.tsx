// Settings → Updates: check GitHub for a newer release and install it. Only the installed copy can
// update itself; the portable .exe and a dev run open the release page to download it instead.
import { useEffect, useState } from 'react'
import { Section } from './Ui'
import type { UpdateStatus } from '../../../shared/types'
import { APP_NAME } from '../../../shared/brand'

export default function UpdatePanel() {
  const [st, setSt] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    void window.poe.update.status().then((r) => r.ok && setSt(r.data))
    return window.poe.on('update:status', (s) => setSt(s as UpdateStatus))
  }, [])
  if (!st) return null
  const busy = st.state === 'checking' || st.state === 'downloading'
  const check = async () => {
    const r = await window.poe.update.check()
    if (r.ok) setSt(r.data)
  }
  const install = async () => {
    const r = await window.poe.update.install()
    if (r.ok) setSt(r.data)
  }
  const line =
    st.state === 'checking'
      ? 'Checking GitHub for a newer version…'
      : st.state === 'none'
        ? `You have the latest version${st.latest ? '' : ' (no releases published yet)'}.`
        : st.state === 'available'
          ? `Version ${st.latest} is out.`
          : st.state === 'downloading'
            ? `Downloading version ${st.latest ?? ''}… ${st.percent ?? 0}%`
            : st.state === 'ready'
              ? `Installing; ${APP_NAME} restarts on its own.`
              : st.state === 'error'
                ? `Couldn't check for updates: ${st.error}`
                : ''
  return (
    <Section
      title="Updates"
      right={
        <button className="btn small" disabled={busy} onClick={check}>
          Check for updates
        </button>
      }
    >
      <div className="update-panel">
        <span className="stat-label">
          {APP_NAME} {st.current}
          {st.kind === 'portable' ? ' (portable)' : st.kind === 'dev' ? ' (development copy)' : ''}
        </span>
        {line && <span className={st.state === 'error' ? 'muted small err' : 'muted small'}>{line}</span>}
        {st.state === 'available' && (
          <>
            {st.notes && <pre className="update-notes">{st.notes}</pre>}
            <button className="btn small primary" onClick={install}>
              {st.kind === 'installed' ? 'Update' : 'Download from GitHub'}
            </button>
            {st.kind !== 'installed' && (
              <span className="muted small">Only the installed version updates itself; this copy opens the release page to download it.</span>
            )}
          </>
        )}
        {st.state === 'downloading' && (
          <div className="update-bar">
            <div style={{ width: `${st.percent ?? 0}%` }} />
          </div>
        )}
      </div>
    </Section>
  )
}
