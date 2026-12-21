import { useState } from 'react'
import { ago, fmt, money, useLoad } from '../lib'
import { Empty, Notice, Section, StatRow, Tile } from '../components/Ui'
import type { Holding, WealthSnapshot } from '../../../shared/types'

export default function WealthView() {
  const holdings = useLoad(() => window.poe.holdings.list(), ['holdings:changed'])
  const history = useLoad(() => window.poe.wealth.history())
  const settings = useLoad(() => window.poe.settings.get())
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const recording = Boolean(settings.data?.wealthCapture)

  async function setRecording(on: boolean) {
    const r = await window.poe.settings.update({ wealthCapture: on })
    if (!r.ok) return setMsg({ kind: 'error', text: r.error })
    settings.setData(r.data)
    // Done recording: value what was recorded, so the history gets a point.
    if (!on && holdings.data?.length) await revalue()
  }

  const snaps = history.data ?? []
  const latest = snaps[snaps.length - 1]
  const prev = snaps[snaps.length - 2]
  const first = snaps[0]
  const div = latest?.divineInExalted ?? 0
  const hours = latest && first && latest.ts > first.ts ? (latest.ts - first.ts) / 3.6e6 : 0
  const perHour = hours > 0 ? (latest.totalExalted - first.totalExalted) / hours : 0

  async function revalue() {
    setBusy(true)
    setMsg(null)
    const r = await window.poe.wealth.snapshot()
    setBusy(false)
    if (r.ok) history.reload()
    else setMsg({ kind: 'error', text: r.error })
  }

  return (
    <>
      <div className="tiles">
        <Tile label="Net Worth" value={latest ? money(latest.totalExalted, div) : '—'} />
        <Tile label="Since Last" value={prev ? signed(latest.totalExalted - prev.totalExalted, div) : '—'} />
        <Tile label="Per Hour" value={hours ? signed(perHour, div) : '—'} />
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Section
        title="Record Stacks"
        right={
          <button className={`btn small ${recording ? 'primary' : ''}`} disabled={!settings.data} onClick={() => setRecording(!recording)}>
            {recording ? 'Stop recording' : 'Start recording'}
          </button>
        }
      >
        <div className="howto">
          <ol>
            <li>
              Press <b>Start recording</b>.
            </li>
            <li>
              In game, open your stash and hover each stack you want counted (your currency tab, for example), then press <b>Ctrl+C</b>. The price popup
              confirms what was recorded (unless popups are turned off below).
            </li>
            <li>
              Press <b>Stop recording</b>. What you recorded is valued and added to the history.
            </li>
          </ol>
          <p className="muted small">
            Copying a stack sets that item's count, so copy it again whenever it changes. Only stacks are recorded (currency, fragments, essences, runes and the
            like), not single pieces of gear.
          </p>
        </div>
        <label className="row wealth-quiet">
          <input
            type="checkbox"
            checked={Boolean(settings.data?.wealthQuiet)}
            disabled={!settings.data}
            onChange={async (e) => {
              const r = await window.poe.settings.update({ wealthQuiet: e.target.checked })
              if (r.ok) settings.setData(r.data)
              else setMsg({ kind: 'error', text: r.error })
            }}
          />
          <span>No price popups while recording</span>
        </label>
        <p className="muted small">Ctrl+C uses the same key as the price check. With this on, copying while recording only records the stack; the list below shows what was saved.</p>
        {recording && <Notice kind="info">{settings.data?.wealthQuiet ? 'Recording quietly: every stack you Ctrl+C in game is saved here, with no price popup.' : 'Recording: every stack you Ctrl+C in game is saved here.'}</Notice>}
      </Section>

      <Holdings list={holdings.data ?? []} onError={(text) => setMsg({ kind: 'error', text })} />

      <Section
        title={`Value${latest ? ` · ${latest.league}` : ''}`}
        right={
          <button className="btn small" disabled={!holdings.data?.length || busy} onClick={revalue}>
            {busy ? 'Pricing…' : 'Revalue'}
          </button>
        }
      >
        <Sparkline snaps={snaps} div={div} />
        {!latest && <Empty>Values appear after you record some stacks.</Empty>}
        {latest && (
          <>
            <div className="muted small" style={{ marginBottom: 6 }}>
              Valued {ago(latest.ts)} · 1 div = {fmt(div, 0)} ex{latest.unpriced ? ` · ${latest.unpriced} unpriced` : ''}
            </div>
            {latest.note && <Notice kind="stub">{latest.note}</Notice>}
            <table className="table">
              <tbody>
                {latest.topItems.map((it) => (
                  <tr key={`${it.tab}|${it.name}`}>
                    <td>
                      <div className="item-cell">
                        {it.icon && <img className="icon" src={it.icon} alt="" />}
                        <span>{it.name}</span>
                      </div>
                    </td>
                    <td className="num muted">×{fmt(it.qty, 0)}</td>
                    <td className="num">{money(it.total, div)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {latest.tabs.length > 1 && (
              <div style={{ marginTop: 10 }}>
                {[...latest.tabs].sort((a, b) => b.value - a.value).map((t) => (
                  <StatRow key={t.name} label={t.name} value={money(t.value, div)} />
                ))}
              </div>
            )}
            <div className="row" style={{ marginTop: 8 }}>
              <span className="grow" />
              <button
                className="btn tiny"
                onClick={async () => {
                  if (confirm(`Delete all ${snaps.length} value snapshots for ${latest.league}?`)) {
                    await window.poe.wealth.clearHistory()
                    history.reload()
                  }
                }}
              >
                Clear history
              </button>
            </div>
          </>
        )}
      </Section>
    </>
  )
}

/** Recorded stacks, newest count of each item. */
function Holdings({ list, onError }: { list: Holding[]; onError: (text: string) => void }) {
  return (
    <Section
      title="Holdings"
      right={
        <>
          <span className="muted small">{list.length} items</span>
          <button
            className="btn tiny"
            disabled={!list.length}
            onClick={async () => {
              if (!confirm(`Remove all ${list.length} recorded stacks? Your value history stays.`)) return
              const r = await window.poe.holdings.clear()
              if (!r.ok) onError(r.error)
            }}
          >
            Clear
          </button>
        </>
      }
    >
      {list.length === 0 && <Empty>Nothing yet. Start recording, then Ctrl+C your stacks in game.</Empty>}
      {list.map((h) => (
        <div key={`${h.item}|${h.base ?? ''}`} className="holding-row">
          <StatRow label={h.base ? `${h.item} (${h.base})` : h.item} value={`×${fmt(h.qty, 0)}`} />
          <span className="muted small holding-age" title={new Date(h.updatedAt).toLocaleString()}>
            {ago(h.updatedAt)}
          </span>
          <button
            className="chip-x"
            title="Remove"
            onClick={async () => {
              const r = await window.poe.holdings.remove(h.item, h.base)
              if (!r.ok) onError(r.error)
            }}
          >
            ×
          </button>
        </div>
      ))}
    </Section>
  )
}

function signed(ex: number, div: number): string {
  return `${ex >= 0 ? '+' : '−'}${money(Math.abs(ex), div)}`
}

/** Net worth over the valuations: hidden until there are two that differ, labelled with low and high. */
function Sparkline({ snaps, div }: { snaps: WealthSnapshot[]; div: number }) {
  const vals = snaps.map((s) => s.totalExalted)
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  if (snaps.length < 2 || max - min < 0.01) return null
  const w = 560
  const h = 70
  const pad = 6
  const xy = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - pad - ((v - min) / (max - min)) * (h - pad * 2)] as const)
  const pts = xy.map(([x, y]) => `${x},${y}`).join(' ')
  return (
    <div className="spark-box">
      <div className="spark-head muted small">
        <span>Net worth · {snaps.length} valuations</span>
        <span className="grow" />
        <span>
          low {money(min, div)} · high {money(max, div)}
        </span>
      </div>
      <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <polygon points={`0,${h} ${pts} ${w},${h}`} fill="rgba(200, 160, 90, 0.12)" />
        <polyline points={pts} fill="none" stroke="var(--gold)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}
