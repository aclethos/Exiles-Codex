// Jewels and the passive tree's sockets: rules both the main process and the windows need.
import type { JewelInfo, TreeNodeView } from './types'

/** The simulator keeps jewels as "Jewel 1", "Jewel 2"… beside the gear slots. */
export const isJewelSlot = (slot: string): boolean => /^Jewel [1-9]\d?$/.test(slot)
export const jewelNumber = (slot: string): number => Number(slot.slice(6))

/** Takes a jewel: a socket, or the Lich's notable that holds one. */
export const isSocket = (n: TreeNodeView): boolean => n.kind === 'jewel' || n.socket === true

/** Sockets other things open: Voices opens the first few sinister ones, an amulet can allocate a named one. */
export function grantedSockets(nodes: TreeNodeView[], voices: number, gear: string[]): TreeNodeView[] {
  const named = new Set(gear.flatMap((t) => [...t.matchAll(/^Allocates (.+?)(?: \(enchant\))?\s*$/gim)].map((m) => m[1].toLowerCase())))
  return nodes.filter((n) => n.granted !== undefined && (n.granted > 0 ? n.granted <= voices : named.has(n.name.toLowerCase())))
}
export const voicesOf = (j?: JewelInfo | null): number => Number(j?.lines.map((l) => /^Allocates (\d+) Sinister Jewel sockets?/i.exec(l)?.[1]).find(Boolean) ?? 0)

/** Why a jewel can't go in a socket, or nothing. */
export function misfit(n: TreeNodeView, j: JewelInfo): string | undefined {
  if (n.socket && (j.rarity === 'UNIQUE' || j.subType)) return 'only basic jewels fit here'
  if (n.granted && j.rarity === 'UNIQUE') return 'uniques do not fit here'
  return undefined
}

/** Name and rarity from item text as the game copies it. */
export function itemHead(text: string): { name: string; base: string; rarity: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const ri = lines.findIndex((l) => /^Rarity:/i.test(l))
  const rarity = (/^Rarity:\s*(\w+)/i.exec(lines[ri] ?? '')?.[1] ?? 'Rare').toLowerCase()
  const body = (ri >= 0 ? lines.slice(ri + 1) : lines).filter((l) => !/^-+$/.test(l))
  const two = rarity === 'rare' || rarity === 'unique'
  return { name: body[0] ?? 'Item', base: two ? body[1] ?? '' : '', rarity }
}
