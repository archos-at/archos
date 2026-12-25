import { isPast } from './log'
import type { DecisionView } from '@/lib/project-decisions/wire'

export interface DecisionFolder {
  name: string
  holds: number
  unconfirmed: number
  open: number
}

/** Where only what is over is left: a link still leads to it. */
export const emptyFolder = (name: string): DecisionFolder => ({ name, holds: 0, unconfirmed: 0, open: 0 })

/** Every category is a folder. What is replaced counts nowhere: it is found by searching. */
export function foldersOf(decisions: readonly DecisionView[]): DecisionFolder[] {
  const folders = new Map<string, DecisionFolder>()
  const count = (name: string | null, as: 'holds' | 'unconfirmed' | 'open'): void => {
    if (name === null) return
    const folder = folders.get(name) ?? emptyFolder(name)
    folder[as] += 1
    folders.set(name, folder)
  }
  for (const decision of decisions) {
    if (!isPast(decision)) count(decision.topic, decision.standing === 'open' ? 'open' : decision.standing === 'unconfirmed' ? 'unconfirmed' : 'holds')
  }
  return [...folders.values()].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))
}

export const sizeOf = ({ holds, unconfirmed, open }: DecisionFolder): number => holds + unconfirmed + open
