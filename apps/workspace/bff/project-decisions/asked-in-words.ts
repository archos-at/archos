import 'server-only'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { documentToAttach } from './sources'
import { decisionsAsked, deskOf, partsReplaced } from './service'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  recordDecisionSchema,
  setAttachedSchema,
  setReplacedSchema,
  type DecisionAnswerRequest,
  type DecisionBasis,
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
  appliesTo?: string | null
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
const HOW_KNOWN: Readonly<Record<DecisionBasis, string>> = { in_writing: 'in writing', by_word: 'by word of mouth' }
/** What is stored beside the sentence: whatever is left out here, a person would agree to unseen. */
const besideIt = ({ topic, appliesTo, reason, basis, teamStatement }: Pick<Change, 'topic' | 'appliesTo' | 'reason' | 'basis' | 'teamStatement'>): string =>
  [
    appliesTo && ` It applies only to ${quoted(appliesTo)}.`,
    topic && ` Topic: ${quoted(topic)}.`,
    reason && ` Reason: ${quoted(reason)}.`,
    basis && ` Known ${HOW_KNOWN[basis]}.`,
    teamStatement && ` The rest of the project reads ${quoted(teamStatement)}.`,
  ]
    .filter(Boolean)
    .join('')
const STAYS_INTERNAL = ' It is internal: only the people it names read it. Everybody else in the project learns that it exists and whom to ask.'
type Lying = { label: string | null; quote: string | null; documentName: string | null; hidden?: boolean }
const lyingWith = (sources: readonly Lying[]): string =>
  sources
    .map(({ label, quote, documentName, hidden }) => {
      const document = documentName !== null ? quoted(documentName) : hidden ? 'a document the person may not open' : null
      const where = [label && quoted(label), document].filter(Boolean).join(', ')
      if (quote) return ` Found in the sentence ${quoted(quote)}${where ? ` (${where})` : ''}.`
      return label ? ` Said: ${where}.` : ` With it: ${where}.`
    })
    .join('')
const lyingWithStored = ({ sources }: DecisionView): string =>
  lyingWith(sources.map(({ label, quote, documentName, state }) => ({ label, quote, documentName, hidden: state !== null })))
const listed = (links: readonly LinkedDecision[]): string => (links.length === 0 ? 'nothing' : links.map(linked).join(', '))

const FIELDS: readonly { key: keyof Change & keyof DecisionView; name: string }[] = [
  { key: 'statement', name: 'wording' },
  { key: 'decidedOn', name: 'day' },
  { key: 'basis', name: 'how it is known' },
  { key: 'reason', name: 'reason' },
  { key: 'topic', name: 'topic' },
  { key: 'appliesTo', name: 'part it applies to' },
  { key: 'teamStatement', name: 'what the rest of the project reads' },
]

const changesTo = (decision: DecisionView, change: Change): string[] =>
  FIELDS.flatMap(({ key, name }) => {
    const [before, after] = [decision[key], change[key]]
    if (after === undefined || after === before) return []
    return [`${name} ${before ? `from ${quoted(before)} ` : ''}to ${after === null ? 'nothing' : quoted(after)}`]
  })

const heldBeside = ({ alongside }: DecisionView): string =>
  alongside.length === 0 ? '' : ` Already confirmed and still holding beside it: ${alongside.map((one) => linked({ ...one, onlyFor: one.appliesTo, confirmed: true })).join(', ')}.`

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
  return `${about}: yes, it was decided so.${besideIt(decision)}${replaces}${heldBeside(decision)}${lyingWithStored(decision)}${decision.internal ? STAYS_INTERNAL : ''}${with_}`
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

const documentNames = async (session: AuthorizedSession, projectId: string, documentIds: readonly string[]): Promise<string[]> =>
  (await Promise.all(documentIds.map((id) => documentToAttach(session, { organizationId: session.organizationId, projectId }, id)))).map(({ source }) => source.documentName ?? '')

async function attachment(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { revision, documentIds = [], takeOff = [] } = setAttachedSchema.parse(body)
  const [[decision], added] = await Promise.all([decisionsAsked(session, projectId, [{ decisionId, revision }]), documentNames(session, projectId, documentIds)])
  const off = decision.sources.filter((source) => takeOff.includes(source.id)).map(({ documentName }) => (documentName === null ? 'a document the person may not open' : quoted(documentName)))
  return `- ${called(decision)}:${added.length > 0 ? ` attach ${added.map(quoted).join(', ')}.` : ''}${takeOff.length > 0 ? ` Take off ${off.join(', ') || 'a document that does not lie with it'}.` : ''}`
}

async function earlierOnes(session: AuthorizedSession, projectId: string, replaces: SetReplacedRequest['replaces'], appliesTo: string | null): Promise<LinkedDecision[]> {
  const [earlier, parts] = await Promise.all([
    decisionsAsked(session, projectId, replaces.map(({ decisionId }) => ({ decisionId }))),
    deskOf(session, projectId, 'read').then((desk) => partsReplaced(desk, replaces, appliesTo)),
  ])
  return earlier.map(({ id, number, statement, standing }, index) => ({
    decisionId: id, number, statement, onlyFor: parts[index].onlyFor, confirmed: standing === 'confirmed',
  }))
}

async function replacement(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { revision, replaces } = setReplacedSchema.parse(body)
  const [decision] = await decisionsAsked(session, projectId, [{ decisionId, revision }])
  const earlier = await earlierOnes(session, projectId, replaces, decision.appliesTo)
  return `- ${called(decision)} takes the place of ${listed(earlier)}. Until now it took the place of ${listed(decision.replaces)}.`
}

async function newRecord(session: AuthorizedSession, projectId: string, body: unknown): Promise<string> {
  const { statement, open, replaces = [], internal, documentIds = [], source, ...given } = recordDecisionSchema.parse(body)
  const [earlier, nameOf, [saidIn], attached] = await Promise.all([
    earlierOnes(session, projectId, replaces, given.appliesTo ?? null),
    namesFor(session),
    documentNames(session, projectId, source?.documentId ? [source.documentId] : []),
    documentNames(session, projectId, documentIds),
  ])
  const what = open ? `A question still to be decided: ${quoted(statement)}` : `A new decision: ${quoted(statement)}${factsOf(given, nameOf)}`
  const taking = earlier.length > 0 ? ` It takes the place of ${listed(earlier)}.` : ''
  const lying = lyingWith([
    ...(source ? [{ label: source.label ?? null, quote: source.quote ?? null, documentName: saidIn ?? null }] : []),
    ...attached.map((documentName) => ({ label: null, quote: null, documentName })),
  ])
  return `- ${what}.${besideIt({ ...given, ...(open && { basis: null }) })}${taking}${lying}${internal ? STAYS_INTERNAL : ''}`
}

async function decided(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { statement, revision, ...given } = decideQuestionSchema.parse(body)
  const [[question], nameOf] = await Promise.all([decisionsAsked(session, projectId, [{ decisionId, revision }]), namesFor(session)])
  return `- The open question ${called(question)} is decided: ${quoted(statement)}${factsOf(given, nameOf)}.${besideIt(given)}`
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
    case DECISION_OPERATIONS.attach:
      return attachment(session, projectId, decisionId, body)
    default:
      return null
  }
}
