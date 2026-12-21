// Which support gems can support which skills, following the game's rules: a support's
// allowed/excluded skill types are postfix expressions (e.g. ["Attack", "Bow", "AND"]) checked
// against the skill's types plus types added by its other supports. One support per family
// per skill (Brutality I and Brutality II can't share a skill), and no duplicates.
import type { GemInfo } from './types'

/** Evaluate a postfix type expression; true if anything left on the stack is true (as the game does). */
export function typeExpr(tokens: string[], has: (t: string) => boolean): boolean {
  const stack: boolean[] = []
  for (const t of tokens) {
    if (t === 'AND') {
      const b = stack.pop() ?? false
      stack.push((stack.pop() ?? false) && b)
    } else if (t === 'OR') {
      const b = stack.pop() ?? false
      stack.push((stack.pop() ?? false) || b)
    } else if (t === 'NOT') stack.push(!(stack.pop() ?? false))
    else stack.push(has(t))
  }
  return stack.some(Boolean)
}

/** Meta skills hold other skills; their slots take supports and the skills they hold. */
export function isMeta(skill: GemInfo | undefined): boolean {
  return Boolean(skill?.types?.includes('Meta'))
}

/** Why `support` can't go on `skill` next to `others` (null if it can). */
export function supportProblem(support: GemInfo, skill: GemInfo | undefined, others: GemInfo[]): string | null {
  if (!skill) return null // unknown skill: can't judge
  if (others.some((o) => o.id === support.id)) return 'Already on this skill'
  const clash = support.family && others.find((o) => o.id !== support.id && o.family === support.family)
  if (clash) return `Can't share a skill with ${clash.name}`
  // Meta gems (Blasphemy, Weaver's Trap, Cast on…) pass their supports to the skills they hold.
  if (isMeta(skill)) return null
  if (support.kind !== 'support') return `${support.name} isn't a support gem`
  const types = new Set(skill.types ?? [])
  for (const o of others) for (const t of o.added ?? []) types.add(t)
  for (const t of support.added ?? []) types.add(t)
  const has = (t: string) => types.has(t)
  if (support.excluded?.length && typeExpr(support.excluded, has)) return `Can't support ${skill.name}`
  if (support.allowed?.length && !typeExpr(support.allowed, has)) return `Doesn't support ${skill.name}`
  return null
}
