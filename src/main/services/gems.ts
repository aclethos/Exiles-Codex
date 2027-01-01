// Skill and support gem list for the build editor, from RePoE (repoe-fork.github.io/poe2).
// skills.min.json is ~19 MB, so only the small derived list is kept on disk (refreshed daily;
// the last copy is used offline).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { dataPath, writeJson } from '../store'
import { vendorDir } from '../pob/engine'
import { treeLayout, treeSkills } from './treeLayout'
import type { GemData, GemInfo } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT
const BASE = 'https://repoe-fork.github.io/poe2'
const FILE = 'gamedata-gems.json'
const MAX_AGE = 24 * 3600 * 1000
/** Bumped when the saved list gains fields, so an older copy is fetched again. 2: support tiers. 3: skill tiers and origin. 4: skills not in the game. */
const FORMAT = 4

interface RawGem {
  base_item?: { display_name?: string }
  color?: string
  gem_type?: string
  grants_skills?: string[]
  requirement_weights?: { strength?: number; dexterity?: number; intelligence?: number }
  crafting_level?: number
  is_lineage?: boolean
}
interface RawSkill {
  is_support?: boolean
  active_skill?: { types?: string[]; minion_types?: string[] }
  support_gem?: { allowed_types?: string[]; excluded_types?: string[]; added_types?: string[] }
}

export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`)
  return (await res.json()) as T
}

const HIDDEN = /^\[(DNT|UNUSED)|^(Removed Skill|Coming Soon|UNUSED)$|\bDNT\b/i

// Checked by hand against the 1.0 data (2026-12-31), for skills no uncut gem makes. The names on the items differ
// ("Load Graven Stakes"), or the skill comes with a choice or a changed item rather than a "Grants Skill" line.
const UNIQUE = new Set('GravenStakes CrossbowRequiem SummonSpiritOfNgamahu KineticOverload Stormhunt SoulCrystal BlueflameBracersChargedflame GelidPalm SmashToSmithereens'.split(' '))
const ASCENDANCY = new Set('TriggeredAbyssalApparition MaligarosPerfection'.split(' '))
// Still in the game's files, but nothing in 1.0 gives them: no uncut gem, item, modifier, rune or passive. One that
// gets an uncut gem again shows by itself.
const GONE = new Set(
  `PlayerDefault1HAxe PlayerDefault2HAxe PlayerDefaultAxeAxe PlayerDefaultClaw PlayerDefaultClawClaw PlayerDefaultFlail
  CastOnDeath CastOnFreeze CastOnIgnite CastOnShock CastOnMeleeKill CastOnMeleeStun CastWhenDamageTaken CastWhenStunned CastWhileChannelling CastCurseOnBlock
  Conductivity Flammability Hypothermia ElementalSiphon DarkTempest Hydra PlaytestAttack PlaytestSlam PlaytestSpell PrimalAvatar SpinningInferno
  SummonMercenaryCompanion DeadRinger DetonateMinion SulphiteGrenade SkeletalWarrior ShieldThrowParryDash Redirection Reflection SiegeOfTime EternalManaTempest`.split(/\s+/)
)

/** Lowercased names of the skills some of Path of Building's data files say items grant. */
function grantedBy(dir: string, keep: (entry: string) => boolean = () => true): Set<string> {
  const out = new Set<string>()
  for (const f of readdirSync(join(vendorDir(), 'pob-poe2', 'Data', dir), { recursive: true, encoding: 'utf8' })) {
    if (!f.endsWith('.lua')) continue
    const text = readFileSync(join(vendorDir(), 'pob-poe2', 'Data', dir, f), 'utf8')
    for (const entry of text.split(/^(?=itemBases\[)/m)) {
      if (!keep(entry)) continue
      for (const m of entry.matchAll(/Grants Skill: (?:Level \S+ )?([^\r\n"\\]+)/g)) out.add(m[1].trim().toLowerCase())
    }
  }
  return out
}

/** Tells whether a skill no uncut gem makes comes from unique items (and no ordinary ones) or an ascendancy. */
async function origins(): Promise<(id: string, name: string) => GemInfo['from']> {
  let unique = new Set<string>()
  let ordinary = new Set<string>()
  try {
    unique = grantedBy('Uniques')
    ordinary = grantedBy('Bases', (e) => !/hidden = true/.test(e)) // hidden bases are for uniques only
  } catch {
    // without the files those skills are listed under Other
  }
  await treeLayout().catch(() => null)
  return (id, name) => {
    const n = name.toLowerCase()
    const key = id.split('/').pop()!.replace('SkillGem', '')
    if (/Ascendan/.test(id) || ASCENDANCY.has(key)) return 'ascendancy'
    if (/Unique/.test(id) || UNIQUE.has(key) || (unique.has(n) && !ordinary.has(n))) return 'unique'
    return treeSkills.has(n) ? 'ascendancy' : undefined
  }
}

async function download(): Promise<Omit<GemData, 'ascendancies'>> {
  const [gems, skills] = await Promise.all([getJson<Record<string, RawGem>>('skill_gems.min.json'), getJson<Record<string, RawSkill>>('skills.min.json')])
  const from = await origins()
  const active: GemInfo[] = []
  const support: GemInfo[] = []
  for (const [id, g] of Object.entries(gems)) {
    const name = g.base_item?.display_name?.trim()
    if (!name || HIDDEN.test(name)) continue
    // Socket colour from the gem's main attribute (str red, dex green, int blue), like the game.
    const w = g.requirement_weights ?? {}
    const top = Math.max(w.strength ?? 0, w.dexterity ?? 0, w.intelligence ?? 0)
    const color: GemInfo['color'] = !top
      ? ((['r', 'g', 'b', 'w'].includes(g.color ?? '') ? g.color : 'w') as GemInfo['color'])
      : w.strength === top
        ? 'r'
        : w.dexterity === top
          ? 'g'
          : 'b'
    const granted = (g.grants_skills ?? []).map((k) => skills[k]).filter(Boolean)
    if (g.gem_type === 'support') {
      const s = granted.find((x) => x.is_support && x.support_gem)?.support_gem
      if (!s) continue
      const info: GemInfo = { id, name, color, kind: 'support', family: id.split('/').pop()!.replace(/^SupportGem/, '').replace(/(One|Two|Three|Four|Five)$/, '') }
      if (s.allowed_types?.length) info.allowed = s.allowed_types
      if (s.excluded_types?.length) info.excluded = s.excluded_types
      if (s.added_types?.length) info.added = s.added_types
      if (g.crafting_level && g.crafting_level >= 1 && g.crafting_level <= 5) info.tier = g.crafting_level
      if (g.is_lineage) info.lineage = true
      support.push(info)
    } else {
      const types = [...new Set(granted.flatMap((x) => [...(x.active_skill?.types ?? []), ...(x.active_skill?.minion_types ?? [])]))]
      if (!types.length) continue // placeholder gems with no real skill
      const info: GemInfo = { id, name, color, kind: g.gem_type === 'spirit' ? 'spirit' : 'active', types }
      const origin = g.crafting_level ? undefined : from(id, name)
      if (g.crafting_level) info.tier = g.crafting_level
      if (origin) info.from = origin
      else if (!g.crafting_level && GONE.has(id.split('/').pop()!.replace('SkillGem', ''))) info.gone = true
      active.push(info)
    }
  }
  const byName = (a: GemInfo, b: GemInfo) => a.name.localeCompare(b.name)
  return { version: new Date().toISOString().slice(0, 10), format: FORMAT, skills: active.sort(byName), supports: support.sort(byName) }
}

let loading: Promise<GemData> | null = null
let loadedAt = 0

export function gemData(): Promise<GemData> {
  if (!loading || Date.now() - loadedAt > MAX_AGE) {
    loadedAt = Date.now()
    loading = load().catch((e) => {
      loading = null
      throw e
    })
  }
  return loading
}

async function load(): Promise<GemData> {
  const path = dataPath(FILE)
  let base: Omit<GemData, 'ascendancies'> | null = null
  if (existsSync(path) && Date.now() - statSync(path).mtimeMs < MAX_AGE) {
    base = JSON.parse(readFileSync(path, 'utf8'))
    if ((base as { format?: number }).format !== FORMAT) base = null
  }
  if (!base) {
    try {
      base = await download()
      writeJson(FILE, base)
    } catch (e) {
      if (!existsSync(path)) throw new Error(`Couldn't download the gem list: ${(e as Error).message}`)
      base = JSON.parse(readFileSync(path, 'utf8')) // offline: last copy
    }
  }
  const ascendancies = await treeLayout()
    .then((t) => t.ascendancies.map(({ id, name, className }) => ({ id, name, className })))
    .catch(() => [])
  return { ...base!, ascendancies }
}
