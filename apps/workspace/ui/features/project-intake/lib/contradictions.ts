import type { IntakeView, Suggestion } from '@/lib/project-intake/types'

const SITE_KEYS: readonly string[] = ['site_address', 'municipality', 'federal_state', 'country']
export const SHOWN_CONTRADICTIONS = 3

function weight(item: Suggestion): number {
  if (SITE_KEYS.includes(item.baseKey)) return 0
  return item.decisive || item.baseKey === 'building_class' ? 1 : 2
}

function weightIn(view: IntakeView): (item: Suggestion) => number {
  const inputs = new Set(view.derivations.flatMap((derivation) => derivation.inputs.map((input) => input.key)))
  return (item) => (inputs.has(item.key) ? Math.min(1, weight(item)) : weight(item))
}

export function contradictionsByWeight(view: IntakeView): Suggestion[] {
  const weightOf = weightIn(view)
  return [...view.contradictions].sort((a, b) => weightOf(a) - weightOf(b))
}

/** What the setup asks: the place, what the class follows from, and what has no row in the profile to settle it on. */
export function classifyingContradictions(view: IntakeView): Suggestion[] {
  const weightOf = weightIn(view)
  const listed = new Set(view.groups.flatMap((group) => group.items.map((item) => item.key)))
  return contradictionsByWeight(view).filter((item) => weightOf(item) < 2 || !listed.has(item.key))
}

/** The few asked at the top; a contradiction without a row of its own in the list is always among them. */
export function askedContradictions(view: IntakeView): Suggestion[] {
  const listed = new Set(view.groups.flatMap((group) => group.items.map((item) => item.key)))
  return contradictionsByWeight(view).filter((item, index) => index < SHOWN_CONTRADICTIONS || !listed.has(item.key))
}
