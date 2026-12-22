import type { AskReason, DecisionSource, Difference, Measured, TakenBack, WorkMode } from './wire'

export interface PastDecision {
  operation: string
  through: DecisionSource | null
  measured?: Measured
  takenBack?: TakenBack
}

export interface Standing {
  mode: WorkMode
  officeAllows: boolean
}

export const mayStandAlone = ({ mode, officeAllows }: Standing): boolean => mode === 'report' && officeAllows

const MISSES_UNTIL_ASKING = 2

export const isMiss = ({ through, measured }: PastDecision): boolean => through === 'mode' && (measured === 'otherwise' || measured === 'unknown')

const staysWrong = (past: PastDecision): boolean => isMiss(past) && past.takenBack !== 'by_mode' && past.takenBack !== 'by_person'

/** Twice otherwise than announced, or once without a way back: from then on this conversation asks. */
export const isBackToAsking = (past: readonly PastDecision[]): boolean =>
  past.filter(isMiss).length >= MISSES_UNTIL_ASKING || past.some(staysWrong)

/** `past` is newest first. A miss makes the next one of its kind ask; a yes of the person clears it. */
export function askedByRecord(operation: string, past: readonly PastDecision[]): AskReason[] {
  if (isBackToAsking(past)) return [{ code: 'back_to_asking' }]
  const latest = past.find((one) => one.operation === operation)
  return latest && isMiss(latest) ? [{ code: 'missed_before' }] : []
}

export interface MeasuredResult {
  measured: Measured
  differs: Difference[]
}

export const asAnnounced: MeasuredResult = { measured: 'as_announced', differs: [] }
export const nothingChanged: MeasuredResult = { measured: 'nothing_changed', differs: [] }
export const cannotTell: MeasuredResult = { measured: 'unknown', differs: [] }
export const resultOf = (differs: Difference[]): MeasuredResult => (differs.length === 0 ? asAnnounced : { measured: 'otherwise', differs })
