// Maxroll PoE2 planner -> .build files.
//
// A planner (maxroll.gg/poe2/planner/<id>) is public JSON at planners.maxroll.gg/profiles/poe2/<id>.
// It holds several profiles (e.g. Campaign, Maps, Endgame); each becomes its own .build.
// - Passives are node numbers with an allocation history ({remove}, {add}, {id, set} for weapon
//   set points); they map to .build ids through the game's passive tree (gameData.ts).
// - Gems already use the game's item paths (Metadata/Items/Gem/SkillGem...).
// - Items map to the inventory ids and slot positions the game writes itself.
import { baseItemNames, passiveTree, type TreeNode } from './gameData'
import type { BuildFile, BuildSlot } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT

type NodeRef = number | { id: number; set?: number } // a plain node, or one bought with weapon-set points
type HistoryEntry = NodeRef | { remove?: NodeRef[]; add?: NodeRef[] }

interface MaxrollItem {
  base: string
  rarity?: string
}

interface MaxrollProfile {
  name: string
  ascendancy?: string
  class?: string
  level?: number
  passives?: { variants: { name: string; history: HistoryEntry[] }[]; active?: number }
  skills?: { steps: { name: string; skills: { gems: { id: string; level?: number }[]; weaponSet?: number }[] }[]; step?: number }
  equipment?: { variants: { name: string; items: Record<string, number> }[]; active?: number }
}

interface MaxrollPlanner {
  id: string
  name: string
  data: {
    profiles: MaxrollProfile[]
    items?: Record<string, MaxrollItem>
    author?: { contentCreator?: string }
    globalNotes?: { intro?: unknown }
  }
}

/** Maxroll slot -> what the game writes in .build files (inventory id + slot position). */
const SLOTS: Record<string, { inventory_id: string; slot_x?: number }> = {
  Weapon: { inventory_id: 'Weapon1' },
  Offhand: { inventory_id: 'Offhand1' },
  Weapon2: { inventory_id: 'Weapon2' },
  Offhand2: { inventory_id: 'Offhand2' },
  Helm: { inventory_id: 'Helm1' },
  BodyArmour: { inventory_id: 'BodyArmour1' },
  Gloves: { inventory_id: 'Gloves1' },
  Boots: { inventory_id: 'Boots1' },
  Amulet: { inventory_id: 'Amulet1' },
  Belt: { inventory_id: 'Belt1' },
  Ring: { inventory_id: 'Ring1' },
  Ring2: { inventory_id: 'Ring2' },
  Flask1: { inventory_id: 'Flask1', slot_x: 0 },
  Flask2: { inventory_id: 'Flask1', slot_x: 1 },
  Charm1: { inventory_id: 'Trinket1', slot_x: 2 },
  Charm2: { inventory_id: 'Trinket1', slot_x: 3 },
  Charm3: { inventory_id: 'Trinket1', slot_x: 4 }
}

/** Accepts a planner link (…/poe2/planner/<id>, optionally #<profile number>) or a build guide page. */
export async function plannerIdFrom(url: URL): Promise<{ id: string; profile?: number }> {
  const m = url.pathname.match(/\/poe2\/planner\/([a-z0-9]+)/i)
  if (m && m[1] !== 'community-builds') {
    const n = Number(url.hash.replace('#', ''))
    return { id: m[1], profile: Number.isInteger(n) && n > 0 ? n - 1 : undefined }
  }
  if (/\/poe2\/build-guides\//.test(url.pathname)) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) throw new Error(`Maxroll page: HTTP ${res.status}`)
    const html = await res.text()
    // The guide's own planner is its "maxroll/planner-page" block; other planner links are menus.
    const block = html.match(/"link":"https:\/\/maxroll\.gg\/poe2\/planner\/([a-z0-9]+)"\},"blockName":"maxroll\/planner-page"/i)
    const ids = block ? [block[1]] : [...html.matchAll(/poe2\/planner\/([a-z0-9]+)(?![a-z0-9-])/gi)].map((x) => x[1])
    if (!ids.length) throw new Error('No planner found on that guide page. Open its planner and paste that link instead.')
    return { id: ids[0] }
  }
  throw new Error('Paste a Maxroll PoE2 planner link (maxroll.gg/poe2/planner/…) or build guide link.')
}

export async function fetchPlanner(id: string): Promise<MaxrollPlanner> {
  const res = await fetch(`https://planners.maxroll.gg/profiles/poe2/${encodeURIComponent(id)}`, { headers: { 'User-Agent': UA } })
  if (res.status === 404) throw new Error('Maxroll has no planner with that id')
  if (!res.ok) throw new Error(`Maxroll planner: HTTP ${res.status}`)
  const outer = (await res.json()) as Omit<MaxrollPlanner, 'data'> & { data: string | MaxrollPlanner['data'] }
  const data = typeof outer.data === 'string' ? (JSON.parse(outer.data) as MaxrollPlanner['data']) : outer.data
  if (!Array.isArray(data?.profiles) || !data.profiles.length) throw new Error('That planner has no build profiles')
  return { ...outer, data }
}

/** Replay the allocation history: order kept, removed nodes dropped, weapon-set points marked. */
export function allocatedPassives(history: HistoryEntry[]): { hash: number; set?: number }[] {
  const order: { hash: number; set?: number }[] = []
  const parse = (r: NodeRef): { hash: number; set?: number } | null => {
    if (typeof r === 'number') return { hash: r }
    if (r && typeof r === 'object' && typeof r.id === 'number') return typeof r.set === 'number' && r.set > 0 ? { hash: r.id, set: r.set } : { hash: r.id }
    return null
  }
  const add = (r: NodeRef) => {
    const n = parse(r)
    if (n && !order.some((p) => p.hash === n.hash && p.set === n.set)) order.push(n)
  }
  const remove = (r: NodeRef) => {
    const n = parse(r)
    if (!n) return
    // A plain remove takes the node off every weapon set; a set-specific one only that set.
    for (let i = order.length - 1; i >= 0; i--) if (order[i].hash === n.hash && (n.set === undefined || order[i].set === n.set)) order.splice(i, 1)
  }
  for (const h of history) {
    if (typeof h === 'number' || (h && typeof h === 'object' && 'id' in h)) add(h as NodeRef)
    else if (h && typeof h === 'object') {
      h.remove?.forEach(remove)
      h.add?.forEach(add)
    }
  }
  return order
}

/** Plain text of a Maxroll rich-text note (Lexical JSON). */
function noteText(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out
  const n = node as { text?: unknown; children?: unknown[]; root?: unknown; type?: string }
  if (typeof n.text === 'string') out.push(n.text)
  if (n.root) noteText(n.root, out)
  n.children?.forEach((c) => noteText(c, out))
  if (n.type === 'paragraph') out.push('\n')
  return out
}

const cleanTitle = (s: string) => s.replace(/\s*build guide\s*$/i, '').trim()

export async function plannerToBuilds(planner: MaxrollPlanner, link: string, only?: number): Promise<{ builds: BuildFile[]; notes: string[] }> {
  const [tree, bases] = await Promise.all([passiveTree(), baseItemNames().catch(() => new Map<string, string>())])
  const { data } = planner
  const notes: string[] = []
  const author = data.author?.contentCreator ? `${data.author.contentCreator} (Maxroll)` : 'Maxroll'
  const intro = noteText(data.globalNotes?.intro).join('').replace(/\n{2,}/g, '\n').trim()
  const title = cleanTitle(planner.name || 'Maxroll build')
  const profiles = only !== undefined && data.profiles[only] ? [data.profiles[only]] : data.profiles

  const builds = profiles.map((p) => {
    // Passives
    const variant = p.passives?.variants?.[p.passives.active ?? 0] ?? p.passives?.variants?.[0]
    const passives: BuildFile['passives'] = []
    let unknown = 0
    for (const a of allocatedPassives(variant?.history ?? [])) {
      const node: TreeNode | undefined = tree.get(a.hash)
      if (!node) {
        unknown++
        continue
      }
      if (node.isAscendancyStart) continue // granted, not allocated
      passives.push(a.set ? { id: node.id, weapon_set: a.set } : { id: node.id })
    }
    if (unknown) notes.push(`${p.name}: ${unknown} passive nodes aren't in the current tree data (patch change?) and were left out.`)

    // Skills: first gem of a group is the skill, the rest its supports.
    const step = p.skills?.steps?.[p.skills.step ?? 0] ?? p.skills?.steps?.[0]
    const skills: BuildFile['skills'] = []
    for (const g of step?.skills ?? []) {
      const gems = (g.gems ?? []).filter((x) => typeof x?.id === 'string')
      const main = gems.find((x) => !/\/SupportGem/i.test(x.id))
      if (!main) continue
      skills.push({ id: main.id, support_skills: gems.filter((x) => x !== main).map((x) => ({ id: x.id })) })
    }

    // Equipment
    const eq = p.equipment?.variants?.[p.equipment.active ?? 0] ?? p.equipment?.variants?.[0]
    const inventory_slots: BuildSlot[] = []
    for (const [slot, itemId] of Object.entries(eq?.items ?? {})) {
      const map = SLOTS[slot]
      const item = data.items?.[String(itemId)]
      if (!map || !item) continue
      const base = bases.get(item.base) ?? item.base.split('/').pop() ?? item.base
      const rarity = item.rarity ? item.rarity[0].toUpperCase() + item.rarity.slice(1) : ''
      inventory_slots.push({ inventory_id: map.inventory_id, slot_x: map.slot_x ?? 0, slot_y: 0, additional_text: rarity ? `${rarity} ${base}` : base })
    }

    const name = `${p.name} - ${title}`
    const build: BuildFile = { name, author, link, ascendancy: p.ascendancy, passives, skills, inventory_slots }
    if (intro) build.description = intro.slice(0, 2000)
    return build
  })
  return { builds, notes }
}
