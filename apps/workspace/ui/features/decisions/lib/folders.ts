import { isPast } from './log'
import type { DecisionHint, DecisionView } from '@/lib/project-decisions/wire'

export interface DecisionFolder {
  name: string
  holds: number
  unconfirmed: number
  open: number
}

/** Every category is a folder. What is replaced counts nowhere: it is found by searching. */
export function foldersOf({ decisions, hints }: { decisions: readonly DecisionView[]; hints: readonly DecisionHint[] }): DecisionFolder[] {
  const folders = new Map<string, DecisionFolder>()
  const count = (name: string | null, as: 'holds' | 'unconfirmed' | 'open'): void => {
    if (name === null) return
    const folder = folders.get(name) ?? { name, holds: 0, unconfirmed: 0, open: 0 }
    folder[as] += 1
    folders.set(name, folder)
  }
  for (const decision of decisions) {
    if (!isPast(decision)) count(decision.topic, decision.standing === 'open' ? 'open' : decision.standing === 'unconfirmed' ? 'unconfirmed' : 'holds')
  }
  for (const { topic } of hints) count(topic, 'holds')
  return [...folders.values()].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))
}

export const sizeOf = ({ holds, unconfirmed, open }: DecisionFolder): number => holds + unconfirmed + open
