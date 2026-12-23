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
import { SIM_SLOTS, type SimBase, type SimFile, type SimItemCheck, type SimModGroup, type SimResult, type SimSpirit, type SimUnique } from '../../shared/types'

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
  for (const slot of SIM_SLOTS) {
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
  if (d.pob && typeof d.pob.xml === 'string' && d.pob.xml.length <= MAX_XML)
    out.pob = { xml: d.pob.xml, name: String(d.pob.name ?? 'Pasted build').slice(0, 120), use: d.pob.use !== false, at: Number(d.pob.at) || Date.now() }
  return out
}

export function writeSim(buildFile: string, data: SimFile): SimFile {
  const sim = clean(data)
  writeFileSync(simPath(buildFile), JSON.stringify(sim, null, 1), 'utf8')
  return sim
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

/** Work out the build: the pasted PoB build when it's switched on, else the .build with our gear. */
export async function simulate(buildFile: string, mainSkill?: number): Promise<SimResult> {
  const t0 = Date.now()
  const sim = readSim(buildFile)
  if (sim.pob?.use) {
    const r = await pob<Raw>({ op: 'loadXml', xml: sim.pob.xml, name: sim.pob.name, mainSkill: mainSkill ?? sim.mainSkill, buffs: sim.buffs ?? {} })
    return { ...r, source: 'pob', mainSkill: r.mainSkill ?? 1, warnings: r.warnings ?? [], ms: Date.now() - t0 }
  }
  const r = await pob<Raw>(buildRequest(buildFile, sim, mainSkill))
  return { ...r, source: 'build', mainSkill: r.mainSkill ?? 1, warnings: r.warnings ?? [], ms: Date.now() - t0 }
}

/** Spirit the saved build's skills need (gems at the simulator's gem level, with its gear). */
export async function spirit(buildFile: string): Promise<SimSpirit> {
  const r = await pob<Raw>({ ...buildRequest(buildFile, readSim(buildFile)), spiritOnly: true })
  return r.spirit ?? { required: 0, list: [] }
}

function buildRequest(buildFile: string, sim: SimFile, mainSkill?: number) {
  const b = readBuild(buildFile)
  const idOf = (p: unknown) => (typeof p === 'string' ? p : String((p as { id?: string })?.id ?? ''))
  const req = {
    op: 'simulate',
    name: b.name,
    level: sim.level,
    className: sim.className ?? '',
    ascendancy: b.ascendancy ?? '',
    passives: (b.passives ?? []).map((p) => ({ id: idOf(p), weapon_set: Number((p as { weapon_set?: number }).weapon_set) || 0 })).filter((p) => p.id),
    skills: (b.skills ?? []).map((s) => ({
      id: idOf(s),
      level: sim.gemLevel,
      quality: sim.gemQuality,
      supports: (s.support_skills ?? []).map((x) => ({ id: idOf(x) }))
    })),
    items: Object.entries(sim.items).map(([slot, text]) => ({ slot, text })),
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
export const checkItem = (text: string) => pob<SimItemCheck>({ op: 'checkItem', text: String(text ?? '').slice(0, MAX_ITEM) })
