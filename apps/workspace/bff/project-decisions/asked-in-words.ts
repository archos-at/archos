import 'server-only'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { decisionsAsked } from './service'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  recordDecisionSchema,
  setReplacedSchema,
  type DecisionAnswerRequest,
  type DecisionView,
  type LinkedDecision,
  type SetReplacedRequest,
} from './wire'
import { DECISION_OPERATIONS } from './operations'

/** More than this nobody reads before saying yes. */
export const MAX_ANSWERS_ASKED_AT_ONCE = 10

type Change = Partial<Pick<DecisionAnswerRequest, 'statement' | 'decidedOn' | 'basis' | 'decidedByUserId' | 'decidedByName'>> & {
  reason?: string | null
  topic?: string | null
  teamStatement?: string | null
}
type NameOf = (userId: string) => string

const quoted = (text: string): string => `"${text.replace(/\s+/g, ' ').trim()}"`
const called = ({ number, statement }: Pick<DecisionView, 'number' | 'statement'>): string => `no. ${number} ${quoted(statement)}`
const linked = ({ number, statement, onlyFor }: LinkedDecision): string =>
  `${number === null || statement === null ? 'an internal decision the person may not read' : called({ number, statement })}${onlyFor ? ` (only for ${quoted(onlyFor)})` : ''}`
const factsOf = ({ decidedByUserId, decidedByName, decidedOn }: Pick<Change, 'decidedByUserId' | 'decidedByName' | 'decidedOn'>, nameOf: NameOf): string => {
  const who = decidedByUserId ? nameOf(decidedByUserId) : decidedByName
  return `${who ? `, decided by ${who}` : ''}${decidedOn ? `${who ? '' : ', decided'} on ${decidedOn}` : ''}`
}
const listed = (links: readonly LinkedDecision[]): string => (links.length === 0 ? 'nothing' : links.map(linked).join(', '))

const FIELDS: readonly { key: keyof Change & keyof DecisionView; name: string }[] = [
  { key: 'statement', name: 'wording' },
  { key: 'decidedOn', name: 'day' },
  { key: 'basis', name: 'how it is known' },
  { key: 'reason', name: 'reason' },
  { key: 'topic', name: 'topic' },
  { key: 'teamStatement', name: 'what the rest of the project reads' },
]

const changesTo = (decision: DecisionView, change: Change): string[] =>
  FIELDS.flatMap(({ key, name }) => {
    const [before, after] = [decision[key], change[key]]
    if (after === undefined || after === before) return []
    return [`${name} ${before ? `from ${quoted(before)} ` : ''}to ${after === null ? 'nothing' : quoted(after)}`]
  })

function answerInWords(decision: DecisionView, answer: DecisionAnswerRequest, nameOf: NameOf): string {
  const about = `${called(decision)}${factsOf(decision, nameOf)}`
  if (answer.answer === 'no') return `${about}: no, nobody decided that. ${decision.standing === 'unconfirmed' && decision.question ? `The question ${quoted(decision.question)} is open again.` : 'It leaves the log.'}`
  const changes = changesTo(decision, answer)
  const with_ = changes.length > 0 ? ` It changes the ${changes.join(', the ')}.` : ''
  if (answer.answer === 'someone_else') {
    const decider = answer.decidedByUserId ? nameOf(answer.decidedByUserId) : (answer.decidedByName ?? 'somebody else')
    return `${about}: ${decider} decided it, not you.${with_}`
  }
  const replaces = decision.replaces.length > 0 ? ` From then on it takes the place of ${listed(decision.replaces)}.` : ''
  return `${about}: yes, it was decided so.${replaces}${with_}`
}

async function namesFor(session: AuthorizedSession): Promise<NameOf> {
  const directory = await loadOrganizationDirectory(session.organizationId)
  return (userId) => (userId === 'me' || userId === session.userId ? 'you' : (directory.get(userId)?.name ?? 'an unknown person'))
}

async function answers(session: AuthorizedSession, projectId: string, body: unknown): Promise<string> {
  const given = answerDecisionsSchema.parse(body).answers
  if (given.length > MAX_ANSWERS_ASKED_AT_ONCE) {
    throw new UnprocessableError(`Ask the person about at most ${MAX_ANSWERS_ASKED_AT_ONCE} decisions at once, so that they read each one.`, { field: 'answers' })
  }
  const [decisions, nameOf] = await Promise.all([decisionsAsked(session, projectId, given), namesFor(session)])
  return decisions.map((decision, index) => `- ${answerInWords(decision, given[index], nameOf)}`).join('\n')
}

async function correction(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const change = correctDecisionSchema.parse(body)
  const [decision] = await decisionsAsked(session, projectId, [{ decisionId, revision: change.revision }])
  return `- ${called(decision)}, a correction of the ${changesTo(decision, change).join(', the ') || 'same words'}.`
}

async function earlierOnes(session: AuthorizedSession, projectId: string, replaces: SetReplacedRequest['replaces']): Promise<LinkedDecision[]> {
  const earlier = await decisionsAsked(session, projectId, replaces.map(({ decisionId }) => ({ decisionId })))
  return earlier.map(({ id, number, statement, standing }, index) => ({
    decisionId: id, number, statement, onlyFor: replaces[index].onlyFor ?? null, confirmed: standing === 'confirmed',
  }))
}

async function replacement(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { revision, replaces } = setReplacedSchema.parse(body)
  const [[decision], earlier] = await Promise.all([decisionsAsked(session, projectId, [{ decisionId, revision }]), earlierOnes(session, projectId, replaces)])
  return `- ${called(decision)} takes the place of ${listed(earlier)}. Until now it took the place of ${listed(decision.replaces)}.`
}

async function newRecord(session: AuthorizedSession, projectId: string, body: unknown): Promise<string> {
  const { statement, open, replaces = [], internal, ...given } = recordDecisionSchema.parse(body)
  if (open) return `- A question still to be decided: ${quoted(statement)}.`
  const [earlier, nameOf] = await Promise.all([earlierOnes(session, projectId, replaces), namesFor(session)])
  const taking = earlier.length > 0 ? ` It takes the place of ${listed(earlier)}.` : ''
  return `- A new decision: ${quoted(statement)}${factsOf(given, nameOf)}.${taking}${internal ? ' It is internal.' : ''}`
}

async function decided(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { statement, revision, ...given } = decideQuestionSchema.parse(body)
  const [[question], nameOf] = await Promise.all([decisionsAsked(session, projectId, [{ decisionId, revision }]), namesFor(session)])
  return `- The open question ${called(question)} is decided: ${quoted(statement)}${factsOf(given, nameOf)}.`
}

/** What the person is asked to agree to, in the stored words: the agent asking never words it. */
export async function decisionChangeInWords(session: AuthorizedSession, operation: string, { params, body }: OperationInput): Promise<string | null> {
  const [projectId, decisionId] = [String(params?.id ?? ''), String(params?.decisionId ?? '')]
  switch (operation) {
    case DECISION_OPERATIONS.record:
      return newRecord(session, projectId, body)
    case DECISION_OPERATIONS.decide:
      return decided(session, projectId, decisionId, body)
    case DECISION_OPERATIONS.answer:
      return answers(session, projectId, body)
    case DECISION_OPERATIONS.correct:
      return correction(session, projectId, decisionId, body)
    case DECISION_OPERATIONS.replaces:
      return replacement(session, projectId, decisionId, body)
    default:
      return null
  }
}
