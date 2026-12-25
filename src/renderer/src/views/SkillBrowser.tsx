// The skill browser: the game's Gemcutting window with every skill in it, so any of them can be
// looked at without owning an uncut gem. Skills are grouped by class and tier as in game; picking one
// plays the game's preview video of it and shows its tooltip at any level.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import '../styles/skills.css'
import EditorMenu from '../components/EditorMenu'
import { gemIcon } from '../components/SkillPanel'
import { Slider } from '../components/Slider'
import KeyText, { plain, wordOf } from '../skills/KeyText'
import { useVideo } from '../skills/useVideo'
import { SKILL_QUALITY, type BookSkill } from '../../../shared/types'

const [W, H] = [2240, 1460] // the art's own size; the whole window is scaled to fit (see main/skills/window.ts)
const urls = (g: Record<string, unknown>) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.split('/').pop()!.replace(/\.\w+$/, ''), v as string]))
const CLASS_ICON = urls(import.meta.glob('../assets/game/tree/classicon/*.png', { eager: true, query: '?url', import: 'default' }))
const TIER = urls(import.meta.glob('../assets/game/gemcut/tier*.webp', { eager: true, query: '?url', import: 'default' }))
const ART = urls(import.meta.glob('../assets/game/gemcut/art/*.webp', { eager: true, query: '?url', import: 'default' }))

/** The game's gemcutting tabs: each class and the group of skills that is its own. */
const CLASSES: [string, string][] = [
  ['Ranger', 'Bow'], ['Huntress', 'Spear'], ['Shadow', 'Dagger & Trap'], ['Monk', 'Quarterstaff'],
  ['Witch', 'Occult'], ['Sorceress', 'Elemental'], ['Templar', 'Flail'], ['Druid', 'Primal'],
  ['Marauder', 'Axe'], ['Warrior', 'Mace'], ['Duelist', 'Sword'], ['Mercenary', 'Crossbow']
]
const ALL = 'All'
const LOUDEST = 300 // % of the volume as recorded
function useKept<T extends string | number>(key: string, first: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => {
    const s = localStorage.getItem(key)
    return s === null ? first : ((typeof first === 'number' ? Number(s) : s) as T)
  })
  return [v, (n) => (localStorage.setItem(key, String(n)), set(n))]
}

interface Word { id: string; x: number; y: number }

export default function SkillBrowser() {
  const [skills, setSkills] = useState<BookSkill[] | null>(null)
  const [error, setError] = useState('')
  const [cls, setCls] = useKept<string>('skills.class', ALL)
  const [kind, setKind] = useKept<string>('skills.kind', 'skill')
  const [level, setLevel] = useKept<number>('skills.level', 20)
  const [quality, setQuality] = useKept<number>('skills.quality', 20)
  const [sound, setSound] = useKept<string>('skills.sound', 'on')
  const [volume, setVolume] = useKept<number>('skills.volume', 100)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<BookSkill | null>(null)
  const [words, setWords] = useState<Word[]>([])
  const [fit, setFit] = useState({ k: 1, x: 0, y: 0 })
  const video = useVideo(picked?.video, sound === 'on' ? volume / 100 : 0)
  const list = useRef<HTMLDivElement>(null)
  const about = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const size = () => {
      const k = Math.min(innerWidth / W, innerHeight / H)
      setFit({ k, x: (innerWidth - W * k) / 2, y: (innerHeight - H * k) / 2 })
    }
    size()
    addEventListener('resize', size)
    return () => removeEventListener('resize', size)
  }, [])
  const read = () => {
    setError('')
    void window.poe.skills.book().then((r) => (r.ok ? setSkills(r.data.skills) : setError(r.error)))
  }
  useEffect(read, [])

  const text = useMemo(() => new Map(skills?.map((s) => [s.id, [s.name, ...s.tags, ...s.weapons, ...s.parts.flatMap((p) => [p.head, plain(p.desc), ...p.levels.at(-1)!.lines.map(plain)])].join('\n').toLowerCase()])), [skills])
  const q = query.trim().toLowerCase()
  // a search looks through every class and both kinds
  const shown = useMemo(() => {
    const group = CLASSES.find(([c]) => c === cls)?.[1]
    return (skills ?? []).filter((s) => (q ? q.split(/\s+/).every((w) => text.get(s.id)!.includes(w)) : s.spirit === (kind === 'spirit') && (!group || s.weapons.includes(group))))
  }, [skills, text, cls, kind, q])
  const tiers = useMemo(() => [...new Set(shown.map((s) => s.tier))].sort((a, b) => a - b).map((t) => ({ t, skills: shown.filter((s) => s.tier === t) })), [shown])
  useEffect(() => void list.current?.scrollTo(0, 0), [cls, kind, q])
  useEffect(() => {
    about.current?.scrollTo(0, 0)
    setWords([])
  }, [picked])

  /** Moving the volume also turns the sound back on. */
  const loud = (v: number) => {
    setVolume(v)
    if (sound !== 'on') setSound('on')
  }

  /** Opens a keyword's explanation beside it; `from` is the box it was pressed in (0: the tooltip). */
  const open = (from: number) => (id: string, e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = (r.left - fit.x) / fit.k
    const y = (r.bottom - fit.y) / fit.k + 8
    setWords((w) => [...w.slice(0, from), { id, x: Math.max(10, Math.min(x, W - 610)), y }])
  }
  useEffect(() => {
    if (!words.length) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      setWords((w) => w.slice(0, -1))
    }
    const press = (e: PointerEvent) => !(e.target as Element).closest?.('.sb-pop, .sb-word') && setWords([])
    addEventListener('keydown', key, true)
    addEventListener('pointerdown', press, true)
    return () => {
      removeEventListener('keydown', key, true)
      removeEventListener('pointerdown', press, true)
    }
  }, [words.length > 0])

  return (
    <div className="sb-app">
      <EditorMenu title="Skill Gems" />
      <div className="sb" style={{ transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.k})` }}>
        <nav className="sb-side">
          <div className="sb-kinds">
            {([['skill', 'Skills'], ['spirit', 'Spirit']] as const).map(([k, label]) => (
              <button key={k} className={!q && kind === k ? 'on' : ''} title={`${label === 'Skills' ? 'Skill' : label} gems`} onClick={() => (setKind(k), setQuery(''))}>
                {label}
              </button>
            ))}
          </div>
          <div className="sb-classes" data-pad-tabs="">
            {CLASSES.map(([c, group]) => (
              <button key={c} className={!q && cls === c ? 'on' : ''} title={`${group} skills`} onClick={() => (setCls(c), setQuery(''))}>
                {CLASS_ICON[c.toLowerCase()] && <img src={CLASS_ICON[c.toLowerCase()]} alt="" />}
                {c}
              </button>
            ))}
            <button className={`all ${!q && cls === ALL ? 'on' : ''}`} onClick={() => (setCls(ALL), setQuery(''))}>
              All Gems
            </button>
          </div>
        </nav>

        <main className="sb-main">
          <div className="sb-paper" ref={list}>
            {tiers.map(({ t, skills }) => (
              <section key={t} className="sb-tier">
                {TIER[`tier${t}`] ? <img className="sb-mark" src={TIER[`tier${t}`]} alt={`Tier ${t}`} /> : <b className="sb-mark">{t}</b>}
                <div className="sb-cards">
                  {skills.map((s) => (
                    <button key={s.id} className={`sb-card ${picked?.id === s.id ? 'on' : ''}`} onClick={() => setPicked(s)}>
                      <span className="sb-icon">{gemIcon(s.id) && <img src={gemIcon(s.id)} alt="" />}</span>
                      <span className="sb-label">
                        <b>{s.name}</b>
                        <em>{s.weapons.join(', ')}</em>
                      </span>
                      {s.video && <i className="sb-has" title="Has a preview video" />}
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {!skills && <div className="sb-none">{error || 'Reading the skill list…'}{error && <button className="btn" onClick={read}>Try again</button>}</div>}
            {skills && !shown.length && <div className="sb-none">{q ? 'No skill matches that.' : 'No gems of this kind here.'}</div>}
          </div>
          <header className="sb-title">
            <h1>Gemcutting</h1>
            <h2>{q ? `${shown.length} found` : kind === 'spirit' ? 'Spirit Gems' : 'Skill Gems'}</h2>
          </header>
          <button className="close-x win-close sb-close" title="Close" onClick={() => void window.poe.ui.window('close')}>×</button>
          <div className="sb-search">
            <input placeholder="Type keywords here…" value={query} onChange={(e) => setQuery(e.target.value)} />
            {query && <button className="sb-clear" title="Clear" onClick={() => setQuery('')} />}
          </div>
        </main>

        <aside className="sb-view">
          <div className="sb-video">
            <h3>{picked?.name ?? 'Skill Preview'}</h3>
            <div className={`sb-screen ${video.state}`} onClick={video.toggle} title={video.state === 'playing' ? 'Pause' : video.state === 'paused' ? 'Play' : undefined}>
              <canvas ref={video.canvas} hidden={video.state !== 'playing' && video.state !== 'paused'} />
              {picked && !picked.video && picked.art && ART[picked.art] && <img className="sb-still" src={ART[picked.art]} alt="" />}
              {video.state === 'paused' && <span className="sb-play" />}
              {!picked && <p>Pick a skill to see it in action.</p>}
              {picked && !picked.video && <p className="low">The game has no preview video for this skill.</p>}
              {picked?.video && video.state === 'loading' && <p>Loading…</p>}
              {picked?.video && video.state === 'error' && <p>{video.error}</p>}
            </div>
            {picked?.video && (
              <div className="sb-level sb-quality sb-volume">
                <span>Volume {volume}%</span>
                <div>
                  <Slider value={volume} min={0} max={LOUDEST} step={10} title="Video volume. 100% is as recorded; higher is louder. The overlay's volume in Settings applies on top." onChange={loud} />
                  <div className="sb-marks">{[0, 100, 200, LOUDEST].map((n) => <button key={n} className={n === volume ? 'on' : ''} data-pad-skip="" onClick={() => loud(n)}>{n}</button>)}</div>
                </div>
                <button className={`sb-sound ${sound}`} title={sound === 'on' ? 'Turn the video sound off' : 'Turn the video sound on'} onClick={() => setSound(sound === 'on' ? 'off' : 'on')}>
                  Sound {sound}
                </button>
              </div>
            )}
          </div>

          {picked && (
            <div className="sb-tip">
              {picked.video && picked.art && ART[picked.art] && <img className="sb-art" src={ART[picked.art]} alt="" />}
              <div className="sb-name">
                <span>{gemIcon(picked.id) && <img src={gemIcon(picked.id)} alt="" />}</span>
                <h3>{picked.name}</h3>
              </div>
              <div className="sb-level" style={{ '--n': level } as CSSProperties}>
                <span>Level {level}</span>
                <Slider value={level} min={1} max={20} title="Gem level" onChange={setLevel} />
              </div>
              <div className="sb-level sb-quality">
                <span>Quality {quality}%</span>
                <div>
                  <Slider value={quality} min={0} max={20} step={5} title="Gem quality" onChange={setQuality} />
                  <div className="sb-marks">{SKILL_QUALITY.map((n) => <button key={n} className={n === quality ? 'on' : ''} data-pad-skip="" onClick={() => setQuality(n)}>{n}</button>)}</div>
                </div>
              </div>
              <div className="sb-about" ref={about}>
                <p className="sb-tags">{picked.tags.join(', ')}</p>
                <p className="sb-fact"><span>Tier</span> {picked.tier}{picked.needs.length > 0 && <> · <span>Requires</span> {picked.needs.join(', ')}</>}</p>
                {picked.parts.map((p, i) => {
                  const at = p.levels[level - 1]
                  const extra = p.quality[SKILL_QUALITY.indexOf(quality)] ?? []
                  return (
                    <div key={i} className="sb-part">
                      {p.head && <h4>{p.head}</h4>}
                      {at.facts.map(([k, v]) => <p key={k} className="sb-fact"><span>{k}:</span> {v}</p>)}
                      {p.desc && <p className="sb-desc"><KeyText text={p.desc} onWord={open(0)} /></p>}
                      {at.lines.map((l, j) => <p key={j} className="sb-stat"><KeyText text={l} onWord={open(0)} /></p>)}
                      {p.quality.length > 0 && <p className="sb-fact sb-q"><span>Additional Effects From Quality:</span>{!extra.length && ` None at ${quality}%`}</p>}
                      {extra.map((l, j) => <p key={j} className="sb-stat"><KeyText text={l} onWord={open(0)} /></p>)}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </aside>

        {words.map((w, i) => <Popup key={i + w.id} w={w} onWord={open(i + 1)} />)}
      </div>
    </div>
  )
}

function Popup({ w, onWord }: { w: Word; onWord: (id: string, e: MouseEvent<HTMLElement>) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(w.y)
  // up from the bottom edge when it would not fit
  useEffect(() => setTop(Math.max(10, Math.min(w.y, H - 10 - (box.current?.offsetHeight ?? 0)))), [w])
  const [term, text] = wordOf(w.id)!
  return (
    <div className="sb-pop" data-pad-closable ref={box} style={{ left: w.x, top }}>
      <h4>{term}</h4>
      {text.split(/\n{2,}/).map((p, i) => <p key={i}><KeyText text={p} onWord={onWord} /></p>)}
    </div>
  )
}
