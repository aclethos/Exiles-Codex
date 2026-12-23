// Settings → Crash log: shows the newest problem and opens the log file. Nothing is sent anywhere.
import { useEffect, useState } from 'react'
import { Section } from './Ui'
import type { CrashLogStatus } from '../../../shared/types'

export default function CrashLogPanel() {
  const [st, setSt] = useState<CrashLogStatus | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const load = () => void window.poe.crashLog.status().then((r) => r.ok && setSt(r.data))
    load()
    return window.poe.on('overlay:shown', load)
  }, [])
  const open = async () => {
    const r = await window.poe.crashLog.open()
    setError(r.ok ? '' : r.error)
  }
  return (
    <Section
      title="Crash Log"
      right={
        <button className="btn small" onClick={open}>
          Open crash log
        </button>
      }
    >
      <div className="update-panel">
        <span className="stat-label">{st?.last ? `Last problem: ${st.last.at}` : 'No problems recorded'}</span>
        {st?.last && <span className="muted small">{st.last.what}</span>}
        {error && <span className="muted small err">{error}</span>}
        <span className="muted small">Kept on this PC and never sent anywhere. If something breaks, you can share the file yourself.</span>
      </div>
    </Section>
  )
}
