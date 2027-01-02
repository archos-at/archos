import 'server-only'
import { ApiError } from '@/lib/api/errors'
import { PRODUCT_NAME } from '@/lib/brand'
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

/** Another client shows the person little more than a title, so what they must see in full is not decided there. */
export function requireOwnCard(what: string): void {
  if (actingDecision()?.decisionSource !== undefined) refuseElsewhere(what)
}

export function refuseElsewhere(what: string): never {
  throw new ApiError(
    403,
    'OWN_CARD_REQUIRED',
    `${what} is decided on its card in ${PRODUCT_NAME}, which shows all of it. Nothing was changed. ` +
      'Tell the person that it waits for them there; one that was not proposed yet needs proposal-create first.',
    { reason: 'own_card' },
  )
}

export function callDecisionSource(): PersonDecisionSource | 'agent' {
  const acting = actingDecision()
  if (!acting) return 'app'
  if (acting.decisionSource === 'elicitation') return 'elicitation'
  if (acting.proposalId || acting.decisionSource === 'app') return 'app'
  return 'agent'
}

export function requirePersonDecision(what: string): PersonDecisionSource {
  const source = callDecisionSource()
  if (source === 'agent') throw new PersonDecisionRequiredError(what)
  return source
}

/** For the few acts a person may hand over (`handedOverAs` in the catalog). Everywhere else a handover counts as the agent. */
export function requireDecisionOrHandover(what: string): PersonDecisionSource | 'handed_over' {
  return actingDecision()?.decisionSource === 'handed_over' ? 'handed_over' : requirePersonDecision(what)
}

/** What widens an agent's own reach takes no yes given anywhere an agent could be the one answering. */
export function requireInTheApp(what: string): void {
  if (actingDecision() === undefined) return
  throw new ApiError(403, 'IN_THE_APP_ONLY', `${what} is done by the person in ${PRODUCT_NAME} themselves. Nothing was changed.`, {
    reason: 'needs_person',
  })
}
