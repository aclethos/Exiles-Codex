// Quick skills / Quick gear: a small window over the game that says what to copy, lists what has been
// copied so far, and saves it all into the build with Done. Ctrl+C does the work (see quickCopy.ts).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useFit } from './useFit'
import { useRelease } from './useRelease'
import { gemIcon } from '../components/SkillPanel'
import { padFocus, usePadConnected } from '../pad'
import ls from '../assets/game/pad/ls.png'
import a from '../assets/game/pad/a.png'
import b from '../assets/game/pad/b.png'
import view from '../assets/game/pad/view.png'
import type { QuickCopy, QuickGem } from '../../../shared/types'

export default function QuickCopyWindow() {
  const [q, setQ] = useState<QuickCopy | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const pad = usePadConnected()
  const ref = useFit<HTMLDivElement>([q, err, asking, pad])
  const done = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useRelease()

  useEffect(() => {
    const show = (p: unknown) => {
      setQ((p as QuickCopy | null) ?? null)
      setErr(null)
      setAsking(false)
    }
    window.poe.quick.state().then((r) => r.ok && show(r.data))
    const offs = [
      window.poe.on('quick:changed', show),
      // View brings the controller here: straight onto Done.
      window.poe.on('pad:status', (p) => {
        const s = p as { active: boolean; mode: boolean }
        if (s.active && s.mode && !document.querySelector('.qc-ask')) requestAnimationFrame(() => done.current && padFocus(done.current))
      })
    ]
    return () => offs.forEach((f) => f())
  }, [])

  // the newest copy stays in view
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [q])

  if (!q) return <div ref={ref} className="em gd qc" />
  const skills = q.kind === 'skills'
  const count = skills ? q.skills.length : q.gear.length
  const last = q.skills[q.skills.length - 1]
  const copy: ReactNode = pad ? <img className="qc-key" src={ls} alt="the left stick" title="Press the left stick" /> : <kbd>Ctrl + C</kbd>

  const save = async () => {
    const r = await window.poe.quick.done()
    if (!r.ok) setErr(r.error)
  }
  const close = () => (count ? setAsking(true) : window.poe.quick.cancel())

  return (
    <div ref={ref} className="em gd qc">
      <div className="em-head">
        <div className="em-plaque">{skills ? 'Quick Skills' : 'Quick Gear'}</div>
        <button className="close-x gd-close" title="Close without saving" onClick={close}>
          Close
        </button>
      </div>
      <div className="gd-body">
        <div className="qc-build">{q.build}</div>
        {skills ? (
          <ol className="qc-how">
            <li>Point at a skill gem and press {copy}</li>
            <li>Do the same for its support gems, in order</li>
            <li>Then copy the next skill gem in your build</li>
          </ol>
        ) : (
          <ol className="qc-how">
            <li>Point at a piece of gear and press {copy}</li>
            <li>Do the same for the rest of your gear</li>
            <li>Copy weapon set I before weapon set II</li>
          </ol>
        )}
        {skills && <div className="qc-need">Your skill gems must be in your inventory to copy their support gems.</div>}
        <div className="qc-note">Price checks are off until you press Done.</div>

        {count > 0 && (
          <div className="gd-list qc-list" ref={list}>
            {q.skills.map((s) => (
              <div key={s.id} className="qc-skill">
                <Gem g={s} />
                <div className="grow">
                  <div className="qc-name">{s.name}</div>
                  <div className="qc-sups">
                    {s.supports.map((x) => <Gem key={x.id} g={x} />)}
                    {!s.supports.length && <span className="muted small">{s.inBuild ? 'Keeps the supports it has in the build' : 'No supports yet'}</span>}
                  </div>
                </div>
              </div>
            ))}
            {q.gear.map((g) => (
              <div key={g.slot} className="gd-row static">
                <span className={`sim-item r-${g.rarity.toLowerCase()}`} title={g.base}>{g.name}</span>
                <span className="muted small">{g.label}</span>
              </div>
            ))}
          </div>
        )}

        {(err || q.msg) && <div className={`qc-msg ${err || !q.msg!.ok ? 'bad' : 'good'}`}>{err ?? q.msg!.text}</div>}
        {last?.supports.length === 1 && last.supports[0].held && (
          <button className="btn tiny qc-split" onClick={() => window.poe.quick.split()}>
            Make {last.supports[0].name} its own skill
          </button>
        )}

        {asking ? (
          <div className="qc-ask">
            <span>Close without saving {count} {skills ? (count === 1 ? 'skill' : 'skills') : count === 1 ? 'item' : 'items'}?</span>
            <button className="btn small danger" onClick={() => window.poe.quick.cancel()}>Discard</button>
            <button className="btn small" onClick={() => setAsking(false)}>Keep going</button>
          </div>
        ) : (
          <button ref={done} className="btn primary qc-done" onClick={save}>
            Done
          </button>
        )}
        {pad && (
          <div className="em-hints">
            <span><img src={view} alt="" />Go to Done</span>
            <span><img src={a} alt="" />Select</span>
            <span><img src={b} alt="" />Back to game</span>
          </div>
        )}
      </div>
    </div>
  )
}

function Gem({ g }: { g: QuickGem }) {
  const icon = gemIcon(g.id)
  return <span className={`qc-gem c-${g.color}`} title={g.held ? `${g.name} (inside this skill)` : g.name} style={icon ? { backgroundImage: `url(${icon})` } : undefined}>{icon ? '' : g.name[0]}</span>
}
