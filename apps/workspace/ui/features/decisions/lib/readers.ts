import type { DecisionView } from '@/lib/project-decisions/view'

export const YOU = Symbol('you')
export const LEAD = Symbol('lead')
export type Reader = string | typeof YOU | typeof LEAD

/** Who still reads an internal decision once `next` is asked instead: whoever wrote it or its question, and `next`. */
export function readersAfter({ createdByName, questionByName }: Pick<DecisionView, 'createdByName' | 'questionByName'>, next: Reader, myName: string | undefined): Reader[] {
  const writers = [questionByName, createdByName].filter((name) => name !== null).map((name) => (name === myName ? YOU : name))
  return [...new Set<Reader>([...writers, next])].sort((a, b) => Number(b === YOU) - Number(a === YOU))
}
