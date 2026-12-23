// Names for the item creator's modifier list. A modifier with one line is shown as the game words it,
// with "#" for its ranges. A hybrid (one modifier, several stats) says so and names every stat, so it
// can't be mistaken for the plain modifier it starts like: "#% increased Hybrid Physical / Accuracy".
const RANGE = /\(-?[\d.]+--?[\d.]+\)/g
const NUMBER = /\(-?[\d.]+--?[\d.]+\)|\d+(?:\.\d+)?/g
const SHORT: Record<string, string> = {
  'Physical Damage': 'Physical',
  'Accuracy Rating': 'Accuracy',
  'Evasion Rating': 'Evasion',
  'Mana Regeneration Rate': 'Mana Regeneration'
}

export function modLabel(lines: string[], fallback: string): string {
  if (lines.length < 2) return (lines[0] ?? fallback).replace(RANGE, '#')
  const text = lines.map((l) => l.replace(NUMBER, '#'))
  const parts = text.map((l) => /^(\+?#%? (?:to|increased|more)) (?:maximum )?(.+)$/.exec(l))
  if (parts.some((p) => !p)) return `Hybrid: ${text.join(' / ')}`
  const stats = parts.map((p) => p![2].split(' and ').map((s) => SHORT[s] ?? s))
  const names = [...new Set(stats.flat())]
  // flat and increased of the same stat, e.g. "+# to Armour" with "#% increased Armour"
  const both = parts.length > 1 && stats[stats.length - 1].every((s) => stats.slice(0, -1).flat().includes(s))
  return `${both ? '+# and #% increased' : parts[0]![1]} Hybrid ${names.join(' / ')}`
}
