// Waystone drawback mods, as patterns ("#" stands for any number). The list is refreshed from
// RePoE's game data at run time (main/services/waystoneMods.ts); this copy is used offline.
// Taken from mods.min.json (area mods that spawn on waystones) on 2026-12-20.
export const WAYSTONE_MODS: string[] = [
  'Monsters deal #% of Damage as Extra Fire',
  'Monsters deal #% of Damage as Extra Cold',
  'Monsters deal #% of Damage as Extra Lightning',
  'Monsters deal #% of Damage as Extra Chaos',
  '#% increased Monster Damage',
  'Monsters have #% increased Critical Hit Chance',
  'Monsters have #% Critical Damage Bonus',
  'Monster Damage Penetrates #% Elemental Resistances',
  'Monsters have #% increased Attack, Cast and Movement Speed',
  'Monsters have #% increased Accuracy Rating',
  'Monsters Break Armour equal to #% of Physical Damage dealt',
  'Monsters have #% chance to Poison on Hit',
  'Monsters have #% chance to inflict Bleeding on Hit',
  'Monsters have #% increased Stun Buildup',
  'Monster have #% increased Elemental Ailment Application',
  '#% more Monster Life',
  '#% Monster Elemental Resistances',
  'Monsters have #% increased Stun Threshold',
  'Monsters have #% increased Ailment Threshold',
  'Monsters take #% reduced Extra Damage from Critical Hits',
  '#% less effect of Curses on Monsters',
  '#% maximum Player Resistances',
  'Players gain #% reduced Flask Charges',
  'Players have #% less Recovery Rate of Life and Energy Shield',
  'Players have #% less Cooldown Recovery Rate',
  'Area has patches of Ignited Ground',
  'Area has patches of Chilled Ground',
  'Area has patches of Shocked Ground'
]

export const DEFAULT_DANGER = [
  'Players have #% less Recovery Rate of Life and Energy Shield',
  '#% maximum Player Resistances',
  'Monster Damage Penetrates #% Elemental Resistances',
  'Players gain #% reduced Flask Charges'
]

const norm = (t: string) =>
  t
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[+-]#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** Does a copied mod line match a warning entry? Patterns use #; plain text matches any part. */
export function dangerMatches(line: string, entry: string): boolean {
  const e = entry.trim()
  if (!e) return false
  return e.includes('#') ? norm(line).includes(norm(e)) : line.toLowerCase().includes(e.toLowerCase())
}

/** Group a pattern for the picker. */
export function modGroup(m: string): string {
  if (/^Players|Player Resistances/.test(m)) return 'Hurts you'
  if (/^Area/.test(m)) return 'Ground effects'
  if (/Life|Resistances|Threshold|Curses|reduced Extra Damage/.test(m) && !/Penetrates/.test(m)) return 'Tougher monsters'
  return 'Monster damage'
}
