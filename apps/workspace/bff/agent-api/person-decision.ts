import 'server-only'
import { ApiError } from '@/lib/api/errors'
import { actingDecision } from './acting-session'

export type PersonDecisionSource = 'app' | 'elicitation'

export const PERSON_DECISION_REQUIRED = 'PERSON_DECISION_REQUIRED'

export class PersonDecisionRequiredError extends ApiError {
  constructor(what: string) {
    super(
      403,
      PERSON_DECISION_REQUIRED,
      `${what} runs only on the person's own yes. Ask them to confirm it when your client asks, or to decide it in the app.`,
      { decides: what },
    )
  }
}

export function callDecisionSource(): PersonDecisionSource | 'agent' {
  const acting = actingDecision()
  if (!acting) return 'app'
  if (acting.decisionSource === 'mode') return 'agent'
  if (acting.proposalId) return 'app'
  if (acting.decisionSource === 'elicitation' || acting.decisionSource === 'app') return acting.decisionSource
  return 'agent'
}

export const decidedByMode = (): boolean => actingDecision()?.decisionSource === 'mode'

/** For what may also run on the person's standing yes, once the platform weighed the facts of this very call. */
export function requireDecision(what: string): void {
  if (!decidedByMode()) requirePersonDecision(what)
}

export function requirePersonDecision(what: string): PersonDecisionSource {
  const source = callDecisionSource()
  if (source === 'agent') throw new PersonDecisionRequiredError(what)
  return source
}
