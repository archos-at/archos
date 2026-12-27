import { RequestError } from '@/lib/api/json-client'
import { DECISION_REFUSAL } from '@/lib/project-decisions/wire'

const KNOWN: ReadonlySet<string> = new Set(Object.values(DECISION_REFUSAL))

/** The key under `refused` that says why nothing was saved. */
export function refusalOf(error: unknown): string {
  if (!(error instanceof RequestError)) return 'other'
  if (error.reason && KNOWN.has(error.reason)) return error.reason
  if (error.status === 404) return 'gone'
  return error.status === 403 ? 'closed' : 'other'
}

const SAYS_READ_AGAIN: ReadonlySet<string> = new Set([
  DECISION_REFUSAL.moved,
  DECISION_REFUSAL.replacedMovedOn,
  DECISION_REFUSAL.replacementNotHolding,
  DECISION_REFUSAL.nothingBeside,
  DECISION_REFUSAL.notYours,
  DECISION_REFUSAL.notOpen,
  DECISION_REFUSAL.notWaiting,
  DECISION_REFUSAL.nothingToReplace,
  DECISION_REFUSAL.folderExists,
  'gone',
])

export const isOutdated = (refusal: string): boolean => SAYS_READ_AGAIN.has(refusal)
