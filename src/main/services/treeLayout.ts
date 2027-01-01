// Passive tree layout for the visual editor, from Path of Building's PoE2 tree data (MIT,
// github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2). It carries readable stat lines,
// exact orbit angles, class-specific node swaps, and the same node ids .build files use.
import { cached } from './gameData'
import type { TreeAttribute, TreeEdge, TreeImage, TreeLayout, TreeNodeKind, TreeNodeView } from '../../shared/types'

const REPO = 'PathOfBuildingCommunity/PathOfBuilding-PoE2'
const FALLBACK_VERSION = '1_0'

interface PobNode {
  skill: number
  stringId?: string
  name?: string
  group?: number
  orbit?: number
  orbitIndex?: number
  stats?: string[]
  connections?: { id: number; orbit: number }[]
  ascendancyName?: string
  isNotable?: boolean
  isKeystone?: boolean
  isMultipleChoice?: boolean // of the passives it leads to, only one can be had
  isMultipleChoiceOption?: boolean
  isJewelSocket?: boolean
  isAttribute?: boolean
  isAscendancyStart?: boolean
  containJewelSocket?: boolean
  sinister?: boolean // a socket nothing on the tree leads to
  aliasPassiveSocket?: string
  isOnlyImage?: boolean
  isQuestReward?: boolean
  isOnlyWeaponSet?: boolean
  isHideConnection?: boolean
  classesStart?: string[]
  options?: Record<string, { name?: string; stats?: string[]; icon?: string }> | { name?: string; stats?: string[]; icon?: string; unlockedBy?: number[] }[]
  icon?: string
  activeEffectImage?: string
  flavourText?: string | string[]
  nodeOverlay?: { alloc: string; path: string; unalloc: string }
  connectionArt?: string
  unlockConstraint?: { nodes: number[] }
}

/** Lines the game has (Metadata/PassiveSkillGraph.psg) that Path of Building's data leaves out. */
const MISSING_LINKS: Record<number, { id: number; orbit: number }[]> = {
  13511: [{ id: 8782, orbit: 0 }] // a jewel socket to Empowering Infusions
}

/** Art names as the app's atlas keeps them (F:/poe2-assets/tools/treepack.py made it). */
const iconKey = (p?: string): string | undefined => p?.split('/passives/').pop()!.replace(/\.dds$/, '')
function frameKeys(o: NonNullable<PobNode['nodeOverlay']>): [string, string, string] {
  // "DeadeyeFrameSmallNormal": every ascendancy shares one set of frames, except the Abyssal Lich
  const key = (s: string) => s.replace(/^(.*)Frame(Small|Large)(Allocated|CanAllocate|Normal)$/, (_, who, size, state) => `${who === 'Abyssal Lich' ? 'Abyss' : 'Asc'}${size}${state}`)
  return [key(o.alloc), key(o.path), key(o.unalloc)]
}

interface PobTree {
  nodes: Record<string, PobNode>
  groups: { x: number; y: number }[] | Record<string, { x: number; y: number }>
  classes: { name: string; ascendancies: { id: string; internalId: string; name: string; background?: { x: number; y: number } }[] }[]
  constants: { orbitRadii: number[]; orbitAnglesByOrbit: number[][] }
}

/** Newest TreeData folder in PoB's dev branch (e.g. "1_0"); checked once a day. */
async function latestVersion(): Promise<string> {
  try {
    const list = await cached<{ name: string; type: string }[]>(
      'gamedata-pob-versions.json',
      `https://api.github.com/repos/${REPO}/contents/src/TreeData?ref=dev`
    )
    const versions = list.filter((e) => e.type === 'dir' && /^\d+_\d+$/.test(e.name)).map((e) => e.name)
    versions.sort((a, b) => {
      const [a1, a2] = a.split('_').map(Number)
      const [b1, b2] = b.split('_').map(Number)
      return a1 - b1 || a2 - b2
    })
    return versions.pop() ?? FALLBACK_VERSION
  } catch {
    return FALLBACK_VERSION
  }
}

/** Lowercased names of the skills passives grant, ascendancy choices included; filled when the tree is read. */
export const treeSkills = new Set<string>()

let layout: Promise<TreeLayout> | null = null
let loadedAt = 0

export function treeLayout(): Promise<TreeLayout> {
  if (!layout || Date.now() - loadedAt > 24 * 3600 * 1000) {
    loadedAt = Date.now()
    layout = build().catch((e) => {
      layout = null
      throw e
    })
  }
  return layout
}

async function build(): Promise<TreeLayout> {
  const version = await latestVersion()
  const t = await cached<PobTree>(`gamedata-pob-tree-${version}.json`, `https://raw.githubusercontent.com/${REPO}/dev/src/TreeData/${version}/tree.json`)
  for (const m of JSON.stringify(t.nodes).matchAll(/"Grants Skill: ([^"\\]+)/g)) treeSkills.add(m[1].trim().toLowerCase())
  const { orbitRadii, orbitAnglesByOrbit } = t.constants

  // Ascendancy display name -> internal id ("Deadeye" -> "Ranger1").
  // Each ascendancy is moved so its background centre sits at the tree's centre, inside the
  // ring of class starts, the way the game shows the chosen ascendancy.
  const ascByName = new Map<string, { id: string; className: string; name: string; dx: number; dy: number }>()
  for (const c of t.classes)
    for (const a of c.ascendancies ?? [])
      ascByName.set(a.name, { id: a.internalId, className: c.name, name: a.name, dx: -(a.background?.x ?? 0), dy: -(a.background?.y ?? 0) })

  const pos = new Map<number, { angle: number; group: number; orbit: number }>()
  const nodes: TreeNodeView[] = []
  const classes: { name: string; root: number }[] = []
  const ascStarts = new Map<string, number>()
  const images: TreeImage[] = []
  let attributes: TreeAttribute[] = []

  for (const n of Object.values(t.nodes)) {
    if (n.group === undefined || !n.stringId || n.isQuestReward) continue
    // Group numbers start at 1; tree.json stores the groups as a 0-based array.
    const g = Array.isArray(t.groups) ? t.groups[n.group - 1] : t.groups[String(n.group)]
    if (!g) continue
    const orbit = n.orbit ?? 0
    const angle = orbitAnglesByOrbit[orbit]?.[n.orbitIndex ?? 0] ?? 0
    const r = orbitRadii[orbit] ?? 0
    const ascInfo = n.ascendancyName ? ascByName.get(n.ascendancyName) : undefined
    if (n.ascendancyName && !ascInfo) continue // ascendancy not in the class list (unreleased)
    const asc = ascInfo?.id
    const x = g.x + r * Math.sin(angle) + (ascInfo?.dx ?? 0)
    const y = g.y - r * Math.cos(angle) + (ascInfo?.dy ?? 0)
    if (n.isOnlyImage) {
      if (n.activeEffectImage && !asc) images.push({ x, y, fx: n.activeEffectImage.split('/').pop()!, of: (n.connections ?? []).map((c) => c.id), needs: n.unlockConstraint?.nodes })
      continue
    }
    pos.set(n.skill, { angle, group: n.group, orbit })
    let kind: TreeNodeKind = 'normal'
    if (n.classesStart?.length) kind = 'classStart'
    else if (n.isAscendancyStart) kind = 'ascStart'
    else if (n.isKeystone) kind = 'keystone'
    else if (n.isNotable) kind = 'notable'
    else if (n.isJewelSocket) kind = 'jewel'
    else if (n.isAttribute) kind = 'attribute'

    const view: TreeNodeView = { h: n.skill, id: n.stringId, name: n.name ?? '', x, y, kind, stats: n.stats ?? [] }
    if (asc) view.asc = asc
    if (n.isOnlyWeaponSet) view.ws = true
    if (n.containJewelSocket && !n.isJewelSocket) view.socket = true
    if (n.sinister) view.granted = Number(/^voices_jewel_slot(\d)/.exec(n.aliasPassiveSocket ?? '')?.[1] ?? 0)
    view.icon = iconKey(n.icon)
    if (n.nodeOverlay) view.frame = frameKeys(n.nodeOverlay)
    if (n.activeEffectImage) view.fx = n.activeEffectImage.split('/').pop()
    if (n.flavourText) view.flavour = [n.flavourText].flat().join('\n')
    const opens = (n.stats ?? []).map((s) => /^Can Allocate Passive Skills from the (\w+)'s starting point/i.exec(s)?.[1]).find(Boolean)
    if (opens) view.start = opens
    if (n.unlockConstraint?.nodes.length) view.needs = n.unlockConstraint.nodes
    if (n.isAttribute && !attributes.length && Array.isArray(n.options))
      attributes = n.options.filter((o) => o.name).map((o) => ({ name: o.name!, stats: o.stats ?? [], icon: iconKey(o.icon) ?? '', needs: o.unlockedBy }))
    if (n.options && !Array.isArray(n.options)) {
      const opts: NonNullable<TreeNodeView['options']> = {}
      for (const [who, o] of Object.entries(n.options)) if (o?.name) opts[who] = { name: o.name, stats: o.stats ?? [], icon: iconKey(o.icon) }
      if (Object.keys(opts).length) view.options = opts
    }
    nodes.push(view)
    if (kind === 'classStart') for (const c of n.classesStart ?? []) classes.push({ name: c, root: n.skill })
    if (kind === 'ascStart' && asc) ascStarts.set(asc, n.skill)
  }

  const shown = new Set(nodes.map((n) => n.h))
  const byHash = new Map(nodes.map((n) => [n.h, n]))
  const edges: TreeEdge[] = []
  const seen = new Set<string>()
  for (const n of Object.values(t.nodes)) {
    if (!shown.has(n.skill)) continue
    for (const c of [...(n.connections ?? []), ...(MISSING_LINKS[n.skill] ?? [])]) {
      if (!shown.has(c.id)) continue
      const key = n.skill < c.id ? `${n.skill}-${c.id}` : `${c.id}-${n.skill}`
      if (seen.has(key)) continue
      seen.add(key)
      const a = byHash.get(n.skill)!
      const b = byHash.get(c.id)!
      if (Boolean(a.asc) !== Boolean(b.asc) || (a.asc && b.asc && a.asc !== b.asc)) continue // never link trees
      if (a.kind === 'classStart' && b.kind === 'classStart') continue
      if (n.isMultipleChoice && a.id !== b.id && t.nodes[c.id]?.isMultipleChoiceOption) b.choice = n.skill
      const edge: TreeEdge = { a: n.skill, b: c.id }
      if (n.connectionArt === 'CharacterPlanned') edge.planned = true
      const pa = pos.get(n.skill)!
      const pb = pos.get(c.id)!
      // The sign says which way it bends. Path of Building draws these the other way round from the game.
      if (c.orbit) edge.arc = { r: orbitRadii[Math.abs(c.orbit)] ?? 0, sweep: c.orbit > 0 ? 0 : 1 }
      else if (pa.group === pb.group && pa.orbit === pb.orbit && pa.orbit > 0) {
        // Neighbours on the same ring follow the ring, the short way round.
        const d = (((pb.angle - pa.angle) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
        edge.arc = { r: orbitRadii[pa.orbit], sweep: d < Math.PI ? 1 : 0 }
      }
      edges.push(edge)
    }
  }

  const ascendancies = [...ascByName.values()]
    .filter((a) => ascStarts.has(a.id))
    .map((a) => ({ id: a.id, name: a.name, className: a.className, start: ascStarts.get(a.id)! }))

  // Bounds of the main tree only (ascendancies sit around its edge).
  const main = nodes.filter((n) => !n.asc)
  const bounds = {
    minX: Math.min(...main.map((n) => n.x)),
    minY: Math.min(...main.map((n) => n.y)),
    maxX: Math.max(...main.map((n) => n.x)),
    maxY: Math.max(...main.map((n) => n.y))
  }
  return { version: version.replace('_', '.'), nodes, edges, classes, ascendancies, bounds, attributes, images }
}
