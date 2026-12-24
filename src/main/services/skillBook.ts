// Every skill players can engrave on a gem, for the skill browser: its class, tier and tooltip at
// each level. Text and numbers come from RePoE (refreshed daily, the last copy is used offline);
// which video, picture and kind of uncut gem each has comes from the game's own tables (skillMedia.json,
// made by F:/poe2-assets/tools/skillbook.mjs).
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dataPath, writeJson } from '../store'
import { getJson } from './gems'
import media from '../../shared/skillMedia.json'
import { SKILL_QUALITY, type BookSkill, type SkillBook, type SkillPart } from '../../shared/types'

const FILE = 'gamedata-skillbook.json'
const MAX_AGE = 24 * 3600 * 1000
const FORMAT = 7
const LEVELS = 20

interface RawGem {
  base_item?: { display_name?: string }
  gem_type?: string
  grants_skills?: string[]
  crafting_types?: string[]
  crafting_level?: number
  requirement_weights?: { strength?: number; dexterity?: number; intelligence?: number }
  tags?: string[]
}
interface RawLevel {
  costs?: Record<string, number>
  reservations?: Record<string, number>
  cooldown?: number
  stored_uses?: number
  attack_speed_multiplier?: number
  attack_time?: number
}
interface RawText {
  stat_text?: Record<string, string>
  damage_multiplier?: number
  crit_chance?: number
}
interface RawQuality {
  stat: string // text with {stat/unit} in it
  stats: Record<string, number> // thousandths per 1% quality
}
interface RawSkill {
  is_support?: boolean
  cast_time?: number
  active_skill?: { description?: string; display_name?: string; types?: string[] }
  per_level?: Record<string, RawLevel>
  static?: RawLevel
  stat_sets?: { label?: unknown[]; per_level?: Record<string, RawText>; static?: RawText & { tooltip_order?: string[]; stats?: { id: string; value?: number }[]; quality_stats?: RawQuality[] } }[]
}

const num = (n: number): string => String(Math.round(n * 100) / 100)
const title = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')
const UNUSED = /\bDNT\b|UNUSED|^Coming Soon$/

const UNITS: Record<string, (v: number) => number> = {
  milliseconds_to_seconds: (v) => v / 1000,
  per_minute_to_per_second: (v) => v / 60,
  divide_by_ten: (v) => v / 10,
  divide_by_one_hundred: (v) => v / 100,
  negate: (v) => -v
}
/** A quality bonus at `q`%. The game rounds the stat itself down first, then turns it into seconds, metres… */
function bonus(b: RawQuality, q: number, fixed: { id: string; value?: number }[]): string[] {
  const add = (id: string): number => Math.trunc((b.stats[id] * q) / 1000)
  if (!Object.keys(b.stats).some(add)) return [] // too little quality for a whole one (+1 chain, +1 limit…)
  return b.stat.split('\n').flatMap((line) => {
    let known = true
    const given: number[] = []
    const text = line
      // figures set by the gem's level, which the lines above already list
      .replace(/,? up to \{plague_bearer_maximum[^}]*\}/, '')
      .replace(/^Gains a Stage every .* maximum of (\{[^}]+\}) Stages$/, '+$1 to maximum Stages')
      .replace(/\{([^}]+)\}/g, (_, token: string) => {
        const cut = token.lastIndexOf('/')
        const id = cut < 0 ? token : token.slice(0, cut)
        const unit = cut < 0 ? undefined : UNITS[token.slice(cut + 1).replace(/_\ddp.*$/, '')]
        if (id in b.stats) given.push(add(id))
        const v = id in b.stats ? add(id) : fixed.find((s) => s.id === id)?.value
        if (v === undefined || (cut >= 0 && !unit)) known = false
        return num((unit ? unit(v ?? 0) : (v ?? 0)) || 0)
      })
    return text && known && (!given.length || given.some(Boolean)) && !UNUSED.test(text) ? [text] : []
  })
}

/** The figures above a skill's text at one level: what it costs, how fast it is, how hard it hits. */
function facts(s: RawSkill, l: number): [string, string][] {
  const at = { ...s.static, ...s.per_level?.[l] }
  const attack = s.active_skill?.types?.includes('Attack')
  const out: [string, string][] = []
  for (const [k, v] of Object.entries(at.reservations ?? {})) if (v) out.push(['Reservation', `${v} ${title(k)}`])
  for (const [k, v] of Object.entries(at.costs ?? {})) if (v) out.push(['Cost', `${v} ${title(k)}`])
  if (at.cooldown) out.push(['Cooldown Time', `${num(at.cooldown / 1000)} sec${(at.stored_uses ?? 1) > 1 ? ` (${at.stored_uses} uses)` : ''}`])
  if (attack && at.attack_time) out.push(['Attack Time', `${num(at.attack_time / 1000)} sec`])
  else if (attack && at.attack_speed_multiplier) out.push(['Attack Speed', `${100 + at.attack_speed_multiplier}% of base`])
  else if (!attack && s.cast_time) out.push(['Cast Time', `${num(s.cast_time / 1000)} sec`])
  return out
}

function parts(gem: string, granted: RawSkill[]): SkillPart[] {
  const out: SkillPart[] = []
  granted.forEach((s, i) => {
    const name = s.active_skill?.display_name ?? ''
    if (s.is_support || UNUSED.test(name)) return
    s.stat_sets?.forEach((set, j) => {
      const label = typeof set.label?.[1] === 'string' && set.label[1] !== 'Base' ? set.label[1] : ''
      const order = set.static?.tooltip_order ?? []
      const levels = Array.from({ length: LEVELS }, (_, n) => {
        const at = { ...set.static, ...set.per_level?.[n + 1] }
        const text = { ...set.static?.stat_text, ...set.per_level?.[n + 1]?.stat_text }
        const f = j ? [] : facts(s, n + 1)
        // a later part's crit is added to the first part's; its damage stands in for it, unless it has none
        const first = j ? { ...s.stat_sets![0].static, ...s.stat_sets![0].per_level?.[n + 1] } : {}
        const crit = (at.crit_chance ?? 0) + (first.crit_chance ?? 0)
        const damage = at.damage_multiplier || first.damage_multiplier
        if (crit) f.push(['Critical Hit Chance', `${num(crit / 100)}%`])
        if (damage) f.push(['Attack Damage', `${damage}%`])
        const rank = (k: string): number => (order.includes(k) ? order.indexOf(k) : order.length)
        const lines = Object.entries(text).sort(([a], [b]) => rank(a) - rank(b)).flatMap(([, t]) => t.split('\n')).filter((t) => t && !UNUSED.test(t))
        return { facts: f, lines }
      })
      const steps = SKILL_QUALITY.map((q) => (set.static?.quality_stats ?? []).flatMap((b) => bonus(b, q, set.static?.stats ?? [])))
      const quality = steps.at(-1)!.length ? steps : []
      const desc = j ? '' : (s.active_skill?.description ?? '')
      // a second skill or a second part of one gets its own heading; empty ones say nothing
      const own = name.replace(/:?\s*\{0\}\s*/, '') // "Command: {0}": the game fills in the minion's skill
      const head = [i && !j && name !== gem ? own : '', label].filter((t, n, all) => t && all.indexOf(t) === n).join(': ')
      if (!desc && !quality.length && levels.every((l) => !l.lines.length && !l.facts.length)) return
      out.push({ head, desc: UNUSED.test(desc) ? '' : desc, levels, quality })
    })
  })
  return out
}

async function download(): Promise<SkillBook> {
  const [gems, skills] = await Promise.all([getJson<Record<string, RawGem>>('skill_gems.min.json'), getJson<Record<string, RawSkill>>('skills.min.json')])
  const out: BookSkill[] = []
  for (const [id, g] of Object.entries(gems)) {
    const name = g.base_item?.display_name?.trim()
    if (!name || UNUSED.test(name) || g.gem_type === 'support' || !g.crafting_types?.length || !g.crafting_level) continue
    const granted = (g.grants_skills ?? []).map((k) => skills[k]).filter(Boolean)
    const p = parts(name, granted)
    if (!p.length) continue
    const m = (media as Record<string, { video?: string; art?: string; spirit?: boolean }>)[id.split('/').pop()!]
    const w = g.requirement_weights ?? {}
    out.push({
      id,
      name,
      tier: g.crafting_level,
      weapons: g.crafting_types,
      // a gem newer than the table: whatever reserves spirit is a spirit gem
      spirit: m ? Boolean(m.spirit) : Boolean(granted[0]?.active_skill?.types?.includes('HasReservation')),
      tags: (g.tags ?? []).filter((t) => !/^(strength|dexterity|intelligence|grants_active_skill)$/.test(t)).map(title),
      needs: ([['Str', w.strength], ['Dex', w.dexterity], ['Int', w.intelligence]] as const).filter(([, v]) => v).map(([k]) => k),
      video: m?.video,
      art: m?.art,
      parts: p
    })
  }
  if (out.length < 50) throw new Error('the list came back almost empty')
  return { format: FORMAT, skills: out.sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name)) }
}

let loading: Promise<SkillBook> | null = null
let loadedAt = 0
export function skillBook(): Promise<SkillBook> {
  if (!loading || Date.now() - loadedAt > MAX_AGE) {
    loadedAt = Date.now()
    loading = load().catch((e) => {
      loading = null
      throw e
    })
  }
  return loading
}
function saved(): SkillBook | null {
  try {
    const b = JSON.parse(readFileSync(dataPath(FILE), 'utf8')) as SkillBook
    return b.format === FORMAT ? b : null
  } catch {
    return null
  }
}
async function load(): Promise<SkillBook> {
  const path = dataPath(FILE)
  const old = saved()
  if (old && existsSync(path) && Date.now() - statSync(path).mtimeMs < MAX_AGE) return old
  try {
    const b = await download()
    writeJson(FILE, b)
    return b
  } catch (e) {
    if (old) return old // offline: last copy
    throw new Error(`Couldn't download the skill list: ${(e as Error).message}`)
  }
}
