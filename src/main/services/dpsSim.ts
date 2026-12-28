// DPS simulator: a build's tree and skills (its .build file), plus gear kept beside it in
// <build>.sim.json, worked out by Path of Building's own engine (pob/engine.ts). A whole build
// pasted from Path of Building or PoB Redux (share code or XML) can stand in for ours.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { shell } from 'electron'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { buildsDir, readBuild } from './builds'
import { backup, safeName } from './fsutil'
import { pob } from '../pob/engine'
import { grantedSockets, isJewelSlot, isSocket, jewelNumber, voicesOf } from '../../shared/jewels'
import { treeLayout } from './treeLayout'
import { SIM_SLOTS, type AffinityInfo, type BuildJewels, type JewelInfo, type SimBase, type SimFile, type SimItemCheck, type SimModGroup, type SimResult, type SimSpirit, type SimUnique } from '../../shared/types'

const MAX_ITEM = 6000
const MAX_XML = 4_000_000

function simPath(buildFile: string): string {
  const name = safeName(buildFile, '.build')
  return join(buildsDir(), name.slice(0, -'.build'.length) + '.sim.json')
}

const blank = (): SimFile => ({ version: 1, level: 90, gemLevel: 20, gemQuality: 0, items: {} })

export function readSim(buildFile: string): SimFile {
  const p = simPath(buildFile)
  if (!existsSync(p)) return blank()
  try {
    return clean(JSON.parse(readFileSync(p, 'utf8')))
  } catch {
    return blank()
  }
}

function clean(d: Partial<SimFile>): SimFile {
  const num = (v: unknown, lo: number, hi: number, def: number) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : def)
  const items: Record<string, string> = {}
  const jewels = Object.keys(d.items ?? {}).filter(isJewelSlot).sort((a, b) => jewelNumber(a) - jewelNumber(b))
  for (const slot of [...SIM_SLOTS, ...jewels]) {
    const t = d.items?.[slot]
    if (typeof t === 'string' && t.trim()) items[slot] = t.slice(0, MAX_ITEM)
  }
  const out: SimFile = {
    version: 1,
    level: num(d.level, 1, 100, 90),
    gemLevel: num(d.gemLevel, 1, 40, 20),
    gemQuality: num(d.gemQuality, 0, 30, 0),
    items
  }
  if (typeof d.className === 'string' && d.className) out.className = d.className.slice(0, 40)
  if (d.mainSkill !== undefined && d.mainSkill !== null) out.mainSkill = num(d.mainSkill, 1, 99, 1)
  const buffs = Object.entries(d.buffs ?? {}).filter(([k, v]) => k.length <= 80 && typeof v === 'boolean').slice(0, 60)
  if (buffs.length) out.buffs = Object.fromEntries(buffs)
  const attrs = Object.entries(d.attributes ?? {}).filter(([k, v]) => k.length <= 80 && typeof v === 'string' && v.length <= 40).slice(0, 400)
  if (attrs.length) out.attributes = Object.fromEntries(attrs)
  const sockets = Object.entries(d.sockets ?? {}).filter(([k, v]) => k.length <= 80 && typeof v === 'string' && isJewelSlot(v)).slice(0, 100)
  if (sockets.length) out.sockets = Object.fromEntries(sockets)
  if (d.pob && typeof d.pob.xml === 'string' && d.pob.xml.length <= MAX_XML)
    out.pob = { xml: d.pob.xml, name: String(d.pob.name ?? 'Pasted build').slice(0, 120), use: d.pob.use !== false, at: Number(d.pob.at) || Date.now() }
  return out
}

export function writeSim(buildFile: string, data: SimFile): SimFile {
  const sim = clean(data)
  writeFileSync(simPath(buildFile), JSON.stringify(sim, null, 1), 'utf8')
  return sim
}

/** The simulator's own edits: attribute choices and sockets belong to the tree window, so they stay as saved. */
export function writeSimEdits(buildFile: string, data: SimFile): SimFile {
  const { attributes, sockets } = readSim(buildFile)
  return writeSim(buildFile, { ...data, attributes, sockets })
}

/** The tree window's attribute choices and socketed jewels (nothing is written when nothing changed). */
export function writeTreeChoices(buildFile: string, attributes: Record<string, string>, sockets: Record<string, string>): void {
  const sim = readSim(buildFile)
  const flat = (a: Record<string, string> = {}) => JSON.stringify(Object.entries(a).sort())
  if (flat(sim.attributes) !== flat(attributes) || flat(sim.sockets) !== flat(sockets)) writeSim(buildFile, { ...sim, attributes, sockets })
}

/** Keep a copy of the gear file before several slots change at once. */
export const backupSim = (buildFile: string): string | null => backup('builds', simPath(buildFile))

/** Keep the gear file with its build when the build is renamed or removed. */
export function moveSim(from: string, to: string | null): void {
  const p = simPath(from)
  if (!existsSync(p)) return
  if (to) renameSync(p, simPath(to))
}

/** A Path of Building share code (or build XML) as XML. Codes are zlib-deflated XML in base64url. */
export function pobXml(text: string): string {
  const t = text.trim()
  if (t.startsWith('<')) return t
  const code = t.replace(/^https?:\/\/\S+\/(?=[A-Za-z0-9_-]{40,}$)/, '').replace(/\s+/g, '')
  if (!/^[A-Za-z0-9_\-+/=]+$/.test(code)) throw new Error('Paste a Path of Building or PoB Redux build code (Export → Generate), or its XML')
  let xml: string
  try {
    xml = inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8')
  } catch {
    throw new Error('That build code could not be read. Copy it again from Path of Building or PoB Redux.')
  }
  if (!/<PathOfBuilding2?\b/.test(xml)) throw new Error('That is not a Path of Building build')
  if (/<PathOfBuilding>/.test(xml) && !/<PathOfBuilding2/.test(xml)) throw new Error('That is a Path of Exile 1 build')
  if (xml.length > MAX_XML) throw new Error('That build is too large')
  return xml
}

type Raw = Omit<SimResult, 'source' | 'warnings' | 'ms' | 'mainSkill'> & { mainSkill?: number; warnings?: string[] }

/** A tree being edited, before it is saved. */
export interface TreeDraft {
  ascendancy: string
  passives: { id: string; weapon_set?: number }[]
  attributes: Record<string, string>
  sockets: Record<string, string>
}
const drafts = new Map<string, TreeDraft>()
/** Count a tree window's unsaved changes (null: the saved tree again). True if that changed anything. */
export function setDraft(buildFile: string, draft: TreeDraft | null): boolean {
  if (!draft) return drafts.delete(buildFile)
  drafts.set(buildFile, draft)
  return true
}

/** Work out the build: the pasted PoB build when it's switched on, else the .build with our gear. */
export async function simulate(buildFile: string, mainSkill?: number): Promise<SimResult> {
  const t0 = Date.now()
  const sim = readSim(buildFile)
  if (sim.pob?.use) {
    const r = await pob<Raw>({ op: 'loadXml', xml: sim.pob.xml, name: sim.pob.name, mainSkill: mainSkill ?? sim.mainSkill, buffs: sim.buffs ?? {} })
    return { ...r, source: 'pob', mainSkill: r.mainSkill ?? 1, warnings: r.warnings ?? [], ms: Date.now() - t0 }
  }
  const draft = drafts.get(buildFile)
  const r = await pob<Raw>(await buildRequest(buildFile, sim, mainSkill, draft))
  return { ...r, source: 'build', draft: Boolean(draft), mainSkill: r.mainSkill ?? 1, warnings: r.warnings ?? [], ms: Date.now() - t0 }
}

/** Spirit the saved build's skills need (gems at the simulator's gem level, with its gear). */
export async function spirit(buildFile: string): Promise<SimSpirit> {
  const r = await pob<Raw>({ ...(await buildRequest(buildFile, readSim(buildFile))), spiritOnly: true })
  return r.spirit ?? { required: 0, list: [] }
}

const idOf = (p: unknown) => (typeof p === 'string' ? p : String((p as { id?: string })?.id ?? ''))

// What each jewel is, read by the engine once per text.
const infos = new Map<string, JewelInfo>()
export async function jewelInfo(texts: string[]): Promise<(JewelInfo | null)[]> {
  const list = texts.slice(0, 100).map((t) => String(t).slice(0, MAX_ITEM))
  const ask = [...new Set(list)].filter((t) => !infos.has(t))
  if (ask.length) {
    const r = await pob<JewelInfo[]>({ op: 'jewels', texts: ask })
    if (infos.size > 500) infos.clear()
    ask.forEach((t, i) => infos.set(t, r[i]))
  }
  return list.map((t) => (infos.get(t)?.ok ? infos.get(t)! : null))
}

/** Sockets the build has: allocated ones, and those a jewel or an item in it opens. */
async function openSockets(items: Record<string, string>, passives: Set<string>, sockets: Record<string, string>): Promise<string[]> {
  const { nodes } = await treeLayout()
  const own = nodes.filter((n) => isSocket(n) && passives.has(n.id)).map((n) => n.id)
  // only Voices opens more, so the engine is asked only when one is in a socket
  const voices = own.map((id) => items[sockets[id]]).filter((t) => t && /Sinister Jewel socket/i.test(t))
  const count = Math.max(0, ...(voices.length ? await jewelInfo(voices) : []).map(voicesOf))
  return [...own, ...grantedSockets(nodes, count, Object.values(items)).map((n) => n.id).filter((id) => !own.includes(id))]
}

/** The build's jewels and sockets, as the tree window has them now. */
export async function buildJewels(buildFile: string): Promise<BuildJewels> {
  const sim = readSim(buildFile)
  const draft = drafts.get(buildFile)
  const sockets = draft?.sockets ?? sim.sockets ?? {}
  const passives = new Set((draft?.passives ?? readBuild(buildFile).passives ?? []).map(idOf))
  return {
    items: Object.entries(sim.items).filter(([slot]) => isJewelSlot(slot)).map(([slot, text]) => ({ slot, text })),
    sockets,
    gear: Object.entries(sim.items).filter(([slot, t]) => !isJewelSlot(slot) && /^Allocates /im.test(t)).map(([, t]) => t),
    open: await openSockets(sim.items, passives, sockets)
  }
}

async function buildRequest(buildFile: string, sim: SimFile, mainSkill?: number, draft?: TreeDraft) {
  const saved = readBuild(buildFile)
  const b = draft ? { ...saved, ascendancy: draft.ascendancy || saved.ascendancy, passives: draft.passives } : saved
  const chosen = draft?.attributes ?? sim.attributes
  const sockets = draft?.sockets ?? sim.sockets ?? {}
  // Builds may list a passive more than once (once per level range). One point pays for it: listed both
  // as regular and for a weapon set, it is regular, as the tree window shows it. Otherwise the path
  // breaks there, and Path of Building drops everything behind it.
  const passives = new Map<string, number>()
  for (const p of b.passives ?? []) {
    const id = idOf(p)
    const ws = Number((p as { weapon_set?: number }).weapon_set) || 0
    if (id) passives.set(id, !passives.has(id) || passives.get(id) === ws ? ws : 0)
  }
  const socketed = Object.entries(sockets).filter(([, slot]) => sim.items[slot])
  const open = new Set(socketed.length ? await openSockets(sim.items, new Set(passives.keys()), sockets) : [])
  // passives picked from several (Path of the Sorceress): Path of Building knows them by number, as options
  const options = new Map((await treeLayout().catch(() => null))?.nodes.flatMap((n): [string, number][] => (n.choice ? [[n.id, n.h]] : [])))
  const req = {
    op: 'simulate',
    name: b.name,
    level: sim.level,
    className: sim.className ?? '',
    ascendancy: b.ascendancy ?? '',
    passives: [...passives].map(([id, weapon_set]) => ({ id, weapon_set, attribute: chosen?.[id], option: options.get(id) })),
    skills: (b.skills ?? []).map((s) => ({
      id: idOf(s),
      level: sim.gemLevel,
      quality: sim.gemQuality,
      supports: (s.support_skills ?? []).map((x) => ({ id: idOf(x) }))
    })),
    items: Object.entries(sim.items).filter(([slot]) => !isJewelSlot(slot)).map(([slot, text]) => ({ slot, text })),
    jewels: socketed.filter(([id]) => open.has(id)).map(([id, slot]) => ({ socket: id, name: slot, text: sim.items[slot] })),
    mainSkill: mainSkill ?? sim.mainSkill,
    buffs: sim.buffs ?? {}
  }
  if (!req.ascendancy && !req.className) throw new Error('This build has no ascendancy. Pick its class in the simulator first.')
  return req
}

export function uniques(query: string): Promise<SimUnique[]> {
  return pob<SimUnique[]>({ op: 'uniques', query: String(query ?? '').slice(0, 60) })
}

export function classes(): Promise<string[]> {
  return pob<string[]>({ op: 'classes' })
}

/** The build was removed: its gear file goes to the Recycle Bin with it. */
export async function removeSim(buildFile: string): Promise<void> {
  const p = simPath(buildFile)
  if (existsSync(p)) await shell.trashItem(p).catch(() => {})
}

/** Paste a Path of Building / PoB Redux build into the simulator and switch to it. */
export function importPob(buildFile: string, text: string): SimFile {
  const xml = pobXml(String(text ?? ''))
  const name = /<Build\b[^>]*\bclassName="([^"]*)"[^>]*\bascendClassName="([^"]*)"/.exec(xml)
  const level = /<Build\b[^>]*\blevel="(\d+)"/.exec(xml)?.[1]
  const label = name ? `${name[2] && name[2] !== 'None' ? name[2] : name[1]}${level ? ` level ${level}` : ''}` : 'Pasted build'
  const sim = readSim(buildFile)
  return writeSim(buildFile, { ...sim, mainSkill: undefined, buffs: undefined, pob: { xml, name: label, use: true, at: Date.now() } })
}

// ---- item creator
export const bases = (slot: string) => pob<SimBase[]>({ op: 'bases', slot: String(slot ?? '').slice(0, 40) })
export const mods = (base: string, ilvl: number) =>
  pob<{ base: string; implicit?: string; groups: SimModGroup[] }>({ op: 'mods', base: String(base ?? '').slice(0, 80), ilvl: Math.max(1, Math.min(100, Number(ilvl) || 82)) })
/** Every affinity, and the tags on these items' modifiers. */
export const affinities = (texts: string[]) => pob<AffinityInfo>({ op: 'affinities', texts: texts.slice(0, 30).map((t) => String(t).slice(0, MAX_ITEM)) })
export const checkItem = (text: string) => pob<SimItemCheck>({ op: 'checkItem', text: String(text ?? '').slice(0, MAX_ITEM) })
