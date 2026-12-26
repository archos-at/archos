import type { CadSelection } from '@/lib/cad/wire'

export const MODEL_QUESTIONS = ['wall', 'door', 'window', 'zone', 'selection', 'summary', 'show', 'check', 'change', 'overview', 'lists', 'stamps'] as const
export type ModelQuestion = (typeof MODEL_QUESTIONS)[number]

/** Above this a question about every single element runs long, so a summary is offered in its place. */
export const MANY_SELECTED = 500

const OF_TYPE: Readonly<Record<string, ModelQuestion>> = { Wall: 'wall', Door: 'door', Window: 'window', Zone: 'zone' }

/** The one type selected, when everything selected is of it. */
export function selectedType(selection: CadSelection | null): string | null {
  const types = Object.keys(selection?.types ?? {})
  return types.length === 1 ? (types[0] ?? null) : null
}

/** What an office does with every model, whatever is selected. */
const ALWAYS: readonly ModelQuestion[] = ['lists', 'stamps']

export function questionsFor(selection: CadSelection | null): ModelQuestion[] {
  return [...firstQuestions(selection), ...ALWAYS]
}

function firstQuestions(selection: CadSelection | null): ModelQuestion[] {
  const count = selection?.count ?? 0
  if (count === 0) return ['show', 'check', 'change']
  if (count > MANY_SELECTED) return ['summary', 'check', 'overview']
  const type = selectedType(selection)
  return [(type && Object.hasOwn(OF_TYPE, type) && OF_TYPE[type]) || 'selection', 'summary', 'check']
}
