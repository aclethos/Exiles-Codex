// Quick skills / Quick gear: while one is running, every item the player copies in game (Ctrl+C, or
// the left stick) goes into a build instead of the price check. Nothing is written until Done.
import { backupSim, readSim, writeSim } from './dpsSim'
import { readBuild, writeBuild } from './builds'
import { gemData } from './gems'
import { itemBases } from './itemBases'
import { parseItemText } from '../../shared/filterModel'
import { isMeta } from '../../shared/gemRules'
import type { BuildSkill, GemInfo, QuickCopy, QuickGem, QuickKind } from '../../shared/types'

const SUPPORTS = 5
const tail = (id: string) => id.split('/').pop()!.toLowerCase()

type Session = { view: QuickCopy; items: Map<string, string>; seen: Set<string>; set: 1 | 2; twoHanded: boolean }
let s: Session | null = null
let queue: Promise<unknown> = Promise.resolve()

export const quickState = (): QuickCopy | null => s?.view ?? null
export const quickCount = (): number => (s ? s.view.skills.length + s.view.gear.length : 0)

export function startQuick(kind: QuickKind, file: string): QuickCopy {
  if (kind !== 'skills' && kind !== 'gear') throw new Error('Unknown quick copy')
  if (s && quickCount()) throw new Error(`Quick ${s.view.kind} is still open for “${s.view.build}”. Press Done there first.`)
  const b = readBuild(file)
  s = {
    view: { kind, file, build: b.name, skills: [], gear: [] },
    items: new Map(),
    seen: new Set(),
    set: 1,
    twoHanded: false
  }
  if (kind === 'skills') void gemData().catch(() => null) // ready before the first copy
  return s.view
}

export function cancelQuick(): void {
  s = null
}

/** One copied item. Copies are handled one at a time, in the order they were made. */
export function addQuick(text: string): Promise<void> {
  const run = queue.then(async () => {
    const now = s
    if (!now) return
    const say = (ok: boolean, t: string) => (now.view.msg = { ok, text: t })
    try {
      if (now.view.kind === 'skills') await addGem(now, text, say)
      else await addGear(now, text, say)
    } catch (e) {
      say(false, (e as Error).message)
    }
  })
  queue = run
  return run
}

type Say = (ok: boolean, t: string) => unknown

const top = (text: string) => {
  const lines = text.replace(/\r/g, '').split(/\n-{4,}(?:\n|$)/)[0].split('\n').map((l) => l.trim()).filter(Boolean)
  return { cls: lines.find((l) => l.startsWith('Item Class:'))?.slice(11).trim() ?? '', names: lines.filter((l) => !/^(Item Class|Rarity):/.test(l)) }
}

/** Several gems can share a name (weapon and unique-item versions): take the one players socket. */
function pick(list: GemInfo[], name: string): GemInfo | undefined {
  const n = name.toLowerCase()
  const hits = list.filter((g) => g.name.toLowerCase() === n)
  const plain = n.replace(/[^a-z0-9]/g, '')
  const rank = (g: GemInfo) => {
    const t = tail(g.id)
    if (t.replace(/^(skill|support)gem/, '') === plain) return 0
    return /triggered|^unique|unique|playerdefault|ascendancy/.test(t) ? 1000 + t.length : t.length
  }
  return hits.sort((a, b) => rank(a) - rank(b))[0]
}

async function addGem(now: Session, text: string, say: Say): Promise<void> {
  const { cls, names } = top(text)
  const name = (names[names.length - 1] ?? '').replace(/^Superior /, '')
  if (/^Uncut/i.test(cls) || /^Uncut/i.test(name)) return void say(false, `${name} isn't cut yet, so it has no skill to add.`)
  if (!/Gem/i.test(cls)) return void say(false, `${name || 'That'} isn't a gem. Copy a skill or support gem.`)
  const data = await gemData()
  const support = /Support/i.test(cls)
  const g = support ? pick(data.supports, name) : pick(data.skills, name)
  if (!g) return void say(false, `${name} isn't in the gem list, so it wasn't added.`)
  const { skills } = now.view
  const last = skills[skills.length - 1]
  const gem: QuickGem = { id: g.id, name: g.name, color: g.color }

  if (support) {
    if (!last) return void say(false, `Copy the skill gem first, then ${g.name}.`)
    if (last.supports.some((x) => x.id === g.id)) return void say(false, `${g.name} is already on ${last.name}.`)
    if (last.supports.length >= SUPPORTS) return void say(false, `${last.name} already has ${SUPPORTS} gems. Copy the next skill gem.`)
    last.supports.push(gem)
    return void say(true, `${g.name} added to ${last.name}`)
  }

  if (last?.id === g.id && !last.supports.length) return void say(true, `${g.name} added. Now its support gems, in order.`)
  if (last?.supports.some((x) => x.id === g.id)) return void say(false, `${g.name} is already in ${last.name}.`)
  // Meta gems hold other skills: the skill copied straight after one is the skill inside it.
  const lastInfo = last && data.skills.find((x) => x.id === last.id)
  if (last && !last.supports.length && isMeta(lastInfo) && !isMeta(g)) {
    last.supports.push({ ...gem, held: true })
    return void say(true, `${g.name} added inside ${last.name}`)
  }
  // Copying a skill again starts it over.
  const again = skills.findIndex((x) => x.id === g.id)
  if (again >= 0) skills.splice(again, 1)
  const build = readBuild(now.view.file)
  skills.push({ ...gem, supports: [], inBuild: (build.skills ?? []).some((x) => tail(x.id) === tail(g.id)) })
  say(true, again >= 0 ? `${g.name} started over. Copy its support gems, in order.` : `${g.name} added. Now its support gems, in order.`)
}

/** The skill just put inside a meta gem was meant as the next skill of the build. */
export function splitQuick(): void {
  const skills = s?.view.skills
  const last = skills?.[skills.length - 1]
  if (!s || !skills || last?.supports.length !== 1 || !last.supports[0].held) return
  const { held: _held, ...gem } = last.supports.pop()!
  const build = readBuild(s.view.file)
  const again = skills.findIndex((x) => x.id === gem.id)
  if (again >= 0) skills.splice(again, 1)
  skills.push({ ...gem, supports: [], inBuild: (build.skills ?? []).some((x) => tail(x.id) === tail(gem.id)) })
  s.view.msg = { ok: true, text: `${gem.name} is its own skill. Now its support gems, in order.` }
}

// ---------------------------------------------------------------- gear

const SINGLE: Record<string, string> = {
  Helmets: 'Helmet', 'Body Armours': 'Body Armour', Gloves: 'Gloves', Boots: 'Boots', Amulets: 'Amulet', Belts: 'Belt', 'Life Flasks': 'Flask 1', 'Mana Flasks': 'Flask 2'
}
const SEVERAL: Record<string, string[]> = { Rings: ['Ring 1', 'Ring 2'], Charms: ['Charm 1', 'Charm 2', 'Charm 3'] }
const OFFHAND = /^(Shields|Tower Shields|Crest Shields|Targes|Bucklers|Foci|Quivers)$/
const TWO_HAND = /^(Bows|Crossbows|Staves|Quarterstaves|Two Hand (Swords|Axes|Maces)|Talismans|Fishing Rods)$/
/** One-handed weapons that can also sit in the off-hand (the simulator's rule). */
const DUAL = /^(One Hand (Swords|Axes|Maces)|Claws|Daggers|Wands|Sceptres)$/
const ONE_HAND = /^(Spears|Flails)$/

const LABEL: Record<string, string> = {
  'Weapon 1': 'Weapon', 'Weapon 2': 'Off-hand', 'Weapon 1 Swap': 'Weapon (swap)', 'Weapon 2 Swap': 'Off-hand (swap)', 'Ring 1': 'Left ring', 'Ring 2': 'Right ring', 'Flask 1': 'Life flask', 'Flask 2': 'Mana flask'
}
const label = (slot: string) => LABEL[slot] ?? slot

function slotFor(now: Session, cls: string): string | null {
  if (SINGLE[cls]) return SINGLE[cls]
  const free = (list: string[]) => list.find((x) => !now.items.has(x)) ?? list[list.length - 1]
  if (SEVERAL[cls]) return free(SEVERAL[cls])
  if (cls === 'Jewels') return free(Array.from({ length: 30 }, (_, i) => `Jewel ${i + 1}`))
  const main = () => (now.set === 1 ? 'Weapon 1' : 'Weapon 1 Swap')
  const off = () => (now.set === 1 ? 'Weapon 2' : 'Weapon 2 Swap')
  if (OFFHAND.test(cls)) {
    // the off-hand of the weapon set being copied; a second one belongs to the swap set
    if (now.items.has(off()) && now.set === 1) now.set = 2
    return off()
  }
  if (TWO_HAND.test(cls) || DUAL.test(cls) || ONE_HAND.test(cls)) {
    if (!now.items.has(main())) return main()
    if (DUAL.test(cls) && !now.twoHanded && !now.items.has(off())) return off()
    now.set = 2
    // both sets are full: the newest copy wins, starting with the swap weapon
    return !now.items.has(main()) || !DUAL.test(cls) || now.twoHanded || now.items.has(off()) ? main() : off()
  }
  return null
}

async function addGear(now: Session, text: string, say: Say): Promise<void> {
  const { cls, names } = top(text)
  const t = text.trim()
  const loot = parseItemText(text, (await itemBases().catch(() => [])).map((b) => b.name))
  const name = names[0] ?? 'That'
  if (/Gem/i.test(cls)) return void say(false, `${name} is a gem. Use Quick skills for gems.`)
  if (now.seen.has(t)) return void say(true, `${name} is already added.`)
  const slot = slotFor(now, cls)
  if (!slot) return void say(false, `${name} doesn't go in a gear slot, so it wasn't added.`)
  if (slot.startsWith('Weapon 1')) now.twoHanded = TWO_HAND.test(cls)
  const old = now.items.get(slot)
  if (old) now.seen.delete(old)
  now.items.set(slot, t)
  now.seen.add(t)
  const row = { slot, label: label(slot), name, base: loot && loot.base !== name ? loot.base : '', rarity: text.match(/^Rarity: (.+?)\r?$/m)?.[1] ?? 'Normal' }
  const at = now.view.gear.findIndex((g) => g.slot === slot)
  if (at >= 0) now.view.gear.splice(at, 1)
  now.view.gear.push(row)
  say(true, `${name} ${old ? 'replaced the last copy in' : 'added to'} ${label(slot)}`)
}

// ---------------------------------------------------------------- done

/** Put everything copied into the build. A failure keeps the copies, so nothing has to be redone. */
export async function finishQuick(): Promise<{ kind: QuickKind; file: string; text: string } | null> {
  await queue
  if (!s) return null
  const { view, items } = s
  const { kind, file } = view
  let text = `Quick ${kind} closed. Nothing was copied, so the build is unchanged.`
  if (kind === 'skills' && view.skills.length) {
    const build = readBuild(file)
    const skills: BuildSkill[] = [...(build.skills ?? [])]
    for (const c of view.skills) {
      // Already in the build: that entry gets the new supports and keeps its place and level range
      // (the last one, when a skill is listed once per level range). Otherwise it goes at the end.
      const at = skills.map((x) => tail(x.id)).lastIndexOf(tail(c.id))
      const old = at >= 0 ? skills[at] : undefined
      const had = old?.support_skills ?? []
      const support_skills = c.supports.length ? c.supports.map((g) => had.find((h) => tail(h.id) === tail(g.id)) ?? { id: g.id }) : had
      if (old) skills[at] = { ...old, support_skills }
      else skills.push({ id: c.id, support_skills })
    }
    writeBuild(file, { ...build, skills }) // keeps a backup of the build as it was
    const n = view.skills.length
    text = `Quick skills saved ${n} ${n === 1 ? 'skill' : 'skills'} to this build.`
  } else if (kind === 'gear' && items.size) {
    readBuild(file) // throws if the build is gone
    const sim = readSim(file)
    backupSim(file)
    writeSim(file, { ...sim, items: { ...sim.items, ...Object.fromEntries(items) } })
    text = `Quick gear saved ${items.size} ${items.size === 1 ? 'item' : 'items'} to this build.`
  }
  s = null
  return { kind, file, text }
}
