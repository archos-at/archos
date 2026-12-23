import type { OperationInput } from '@/lib/agent-api/dispatch'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { AskReason, Difference, EstablishedFacts, Measured, StoredCall } from './wire'

export interface Weighed {
  readonly asks: readonly AskReason[]
  readonly facts: EstablishedFacts
  /** What undoes the call, given the id of what it made. */
  readonly wayBack?: (made: string | null) => StoredCall
}

export interface MeasuredResult {
  readonly measured: Measured
  readonly differs: readonly Difference[]
}

/** How an operation shows from facts that one call of it is safe without asking. One that shows nothing always asks. */
export interface StandsAlone {
  readonly weigh: (session: AuthorizedSession, input: OperationInput) => Promise<Weighed>
  /** Compares what stands now with what was asked for: when it was done, and again before somebody takes it back. */
  readonly measure: (session: AuthorizedSession, input: OperationInput, made: string | null) => Promise<MeasuredResult>
}

export const nothingChanged: MeasuredResult = { measured: 'nothing_changed', differs: [] }
export const cannotTell: MeasuredResult = { measured: 'unknown', differs: [] }
export const resultOf = (differs: readonly Difference[]): MeasuredResult => ({ measured: differs.length === 0 ? 'as_announced' : 'otherwise', differs })
export const isMiss = ({ measured }: MeasuredResult): boolean => measured === 'otherwise' || measured === 'unknown'
