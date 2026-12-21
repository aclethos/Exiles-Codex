// A small window pinned over the game with the chosen build: skills and gear for your level.
import { useEffect, useState } from 'react'
import { gemName, useLoad } from '../lib'
import GameText from '../components/GameText'
import { slotLabel } from '../views/BuildsView'
import { CAMPAIGN } from '../../../shared/campaign'
import { useClickThrough } from './useClickThrough'
import { useRelease } from './useRelease'
import Grip from './Grip'
import { TrackerItem } from '../components/Tracker'
import { CharacterPicker } from '../views/PlayView'
import type { BuildFile, LevelInterval } from '../../../shared/types'

const KEY = 'guide.build'
/** the build each character last had open, by character name */
const BY_CHAR = 'guide.buildByChar'
const byChar = (): Record<string, string> => JSON.parse(localStorage.getItem(BY_CHAR) ?? '{}')
const ROMAN: Record<string, string> = { One: 'I', Two: 'II', Three: 'III', Four: 'IV', Five: 'V' }
/** Names as the game shows them: "Brutality Two" -> "Brutality II", no "Unique Skill Gem" prefix. */
const nice = (id: string) => gemName(id).replace(/^(Unique Skill Gem|Ascendancy) /, '').replace(/ (One|Two|Three|Four|Five)$/, (_, n: string) => ' ' + ROMAN[n])
type When = 'now' | 'later' | 'past'

function when(iv: LevelInterval | undefined, level: number | undefined): When {
  if (!iv || !level) return 'now'
  if (level < iv[0]) return 'later'
  if (iv[1] > 0 && level > iv[1]) return 'past'
  return 'now'
}

export default function GuideOverlay() {
  const builds = useLoad(() => window.poe.builds.list(), ['builds:changed'])
  const game = useLoad(() => window.poe.game.state(), ['game:state'])
  const camp = useLoad(() => window.poe.campaign.progress(), ['campaign:changed', 'game:state'])
  const [file, setFile] = useState(() => localStorage.getItem(KEY) ?? '')
  const [build, setBuild] = useState<BuildFile | null>(null)
  const [locked, setLocked] = useState(() => localStorage.getItem('guide.locked') === '1')
  const [showPast, setShowPast] = useState(false)
  // Lines checked off as done, kept per build; hidden unless "Show" is on.
  const [doneAll, setDoneAll] = useState<Record<string, string[]>>(() => JSON.parse(localStorage.getItem('guide.done') ?? '{}'))
  const [showDone, setShowDone] = useState(() => localStorage.getItem('guide.showDone') === '1')
  useClickThrough(locked)
  useRelease()

  const list = builds.data ?? []
  const chosen = list.some((b) => b.file === file) ? file : (list[0]?.file ?? '')
  useEffect(() => {
    if (!chosen) return setBuild(null)
    let live = true
    const load = () => window.poe.builds.read(chosen).then((r) => live && setBuild(r.ok ? r.data : null))
    load()
    const off = window.poe.on('builds:changed', load)
    return () => {
      live = false
      off()
    }
  }, [chosen])

  const level = game.data?.level
  const who = game.data?.character ?? ''
  // Switching character brings back the build that character had open.
  useEffect(() => {
    const f = who && byChar()[who]
    if (f) setFile(f)
  }, [who])
  const mine = useLoad(() => window.poe.game.characters(), ['game:state'])
  const chars = mine.data ?? []
  const campPoints = CAMPAIGN.filter((c) => camp.data?.done.includes(c.id)).reduce((n, c) => n + (c.points ?? 0), 0)
  const skills = (build?.skills ?? []).map((s, i) => ({ s, w: when(s.level_interval, level), key: `skill:${i}:${s.id}` }))
  const gear = (build?.inventory_slots ?? []).filter((s) => s.additional_text?.trim() || s.unique_name).map((s, i) => ({ s, w: when(s.level_interval, level), key: `gear:${i}:${slotLabel(s)}` }))
  const done = new Set(doneAll[chosen] ?? [])
  const toggleDone = (key: string) => {
    const next = done.has(key) ? [...done].filter((k) => k !== key) : [...done, key]
    const all = { ...doneAll, [chosen]: next }
    localStorage.setItem('guide.done', JSON.stringify(all))
    setDoneAll(all)
  }
  const shown = <T extends { w: When; key: string }>(xs: T[]) => xs.filter((x) => (x.w !== 'past' || showPast) && (showDone || !done.has(x.key)))
  const pastCount = [...skills, ...gear].filter((x) => x.w === 'past').length

  return (
    <div className={`float-card guide qt-guide ${locked ? 'locked' : ''}`}>
      <div className="guide-head" data-grab>
        <span className="guide-title">Build guide</span>
        <span className="grow" />
        <button
          className="btn tiny"
          title={showDone ? 'Hide the lines checked off as done' : 'Show the lines checked off as done, struck through'}
          onClick={() => {
            localStorage.setItem('guide.showDone', showDone ? '0' : '1')
            setShowDone(!showDone)
          }}
        >
          {showDone ? 'Hide' : 'Show'}
        </button>
        <button className="btn tiny" title={locked ? 'Catch clicks again' : 'Let clicks pass through to the game (the title bar stays clickable)'} onClick={() => {
          localStorage.setItem('guide.locked', locked ? '0' : '1')
          setLocked(!locked)
        }}>
          {locked ? 'Unlock' : 'Lock'}
        </button>
        <button className="close-x small" title="Close" onClick={() => window.poe.ui.close()}>
          ×
        </button>
      </div>
      <div className="guide-body">
        <select
          className="input small"
          data-grab
          value={chosen}
          onChange={(e) => {
            localStorage.setItem(KEY, e.target.value)
            if (who) localStorage.setItem(BY_CHAR, JSON.stringify({ ...byChar(), [who]: e.target.value }))
            setFile(e.target.value)
          }}
        >
          {!list.length && <option value="">No builds yet</option>}
          {list.map((b) => (
            <option key={b.file} value={b.file}>
              {b.name}
            </option>
          ))}
        </select>
        <div className="row guide-char" data-grab>
          <CharacterPicker name={game.data?.character ?? ''} chars={chars} />
        </div>
        <div className="muted small guide-level">
          {level ? (
            <>
              level {level} · about {level - 1 + campPoints} passive points
              {build?.passives && <> · build uses {build.passives.length}</>}
            </>
          ) : (
            'Level up once with the game running and your level shows here.'
          )}
        </div>

        <div className="qt qt-body">
          <div className="qt-caption">Skills</div>
          {!skills.length && <div className="qt-obj">This build lists no skills.</div>}
          {shown(skills).map(({ s, w, key }) => (
            <TrackerItem
              key={key}
              checked={done.has(key)}
              onCheck={() => toggleDone(key)}
              title={nice(s.id)}
              sub={s.level_interval ? `lvl ${s.level_interval[0]}${s.level_interval[1] > 0 ? `–${s.level_interval[1]}` : '+'}${w === 'later' ? ' · later' : ''}` : w === 'later' ? 'later' : undefined}
              lit={w === 'now'}
              dim={w !== 'now'}
              lines={s.support_skills?.length ? [s.support_skills.map((x) => nice(x.id)).join(' · ')] : []}
            />
          ))}

          {gear.length > 0 && <div className="qt-caption qt-gap">Gear</div>}
          {shown(gear).map(({ s, w, key }) => (
            <TrackerItem
              key={key}
              checked={done.has(key)}
              onCheck={() => toggleDone(key)}
              title={
                <>
                  {slotLabel(s)}
                  {s.unique_name && <span className="unique-name"> {s.unique_name}</span>}
                </>
              }
              sub={w === 'later' ? 'later' : undefined}
              dim={w !== 'now'}
              lines={s.additional_text?.trim() ? [<GameText key="t" text={s.additional_text} />] : []}
            />
          ))}
        </div>
        {pastCount > 0 && (
          <button className="btn tiny" onClick={() => setShowPast(!showPast)}>
            {showPast ? 'Hide' : 'Show'} {pastCount} for lower levels
          </button>
        )}
      </div>
      <Grip />
    </div>
  )
}
