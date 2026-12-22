import type { OperationInput } from '@/lib/agent-api/dispatch'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { MeasuredResult } from './decide'
import type { AskReason, EstablishedFacts, StoredCall } from './wire'

/** With no reason to ask, the call may run on the standing yes of its person. */
export interface Weighed {
  readonly asks: readonly AskReason[]
  readonly facts: EstablishedFacts
  readonly wayBack?: StoredCall
}

export interface MeasuredCall extends MeasuredResult {
  readonly wayBack?: StoredCall
}

/** How an operation shows from facts that one call of it is safe without asking. One that shows nothing always asks. */
export interface StandsAlone {
  readonly weigh: (session: AuthorizedSession, input: OperationInput) => Promise<Weighed>
  readonly measure: (session: AuthorizedSession, input: OperationInput, answer: unknown) => Promise<MeasuredCall>
  /** Whether the way back would undo only what the call did, and nothing somebody did since. */
  readonly mayGoBack?: (session: AuthorizedSession, input: OperationInput, wayBack: StoredCall) => Promise<boolean>
  readonly isUndone?: (session: AuthorizedSession, input: OperationInput) => Promise<boolean>
}
