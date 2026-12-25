import 'server-only'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { nameToAttach } from './sources'
import { decisionsAsked } from './service'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  recordDecisionSchema,
  setAttachedSchema,
  setReplacedSchema,
  type DecisionAnswerRequest,
  type DecisionView,
  type LinkedDecision,
} from './wire'
import { DECISION_OPERATIONS } from './operations'

/** More than this nobody reads before saying yes. */
export const MAX_ANSWERS_ASKED_AT_ONCE = 10

type Change = Partial<Pick<DecisionAnswerRequest, 'statement' | 'decidedOn' | 'decidedByUserId' | 'decidedByName'>> & {
  reason?: string | null
  folder?: string | null
  appliesTo?: string | null
}
type NameOf = (userId: string) => string

const quoted = (text: string): string => `"${text.replace(/\s+/g, ' ').trim()}"`
const called = ({ number, statement }: Pick<DecisionView, 'number' | 'statement'>): string => `no. ${number} ${quoted(statement)}`
const forPart = (appliesTo: string | null | undefined): string => (appliesTo ? ` (only for ${quoted(appliesTo)})` : '')
const linked = ({ number, statement }: LinkedDecision): string =>
  number === null || statement === null ? 'an internal decision the person may not read' : called({ number, statement })
const factsOf = ({ decidedByUserId, decidedByName, decidedOn }: Pick<Change, 'decidedByUserId' | 'decidedByName' | 'decidedOn'>, nameOf: NameOf): string => {
  const who = decidedByUserId ? nameOf(decidedByUserId) : decidedByName
  return `${who ? `, decided by ${who}` : ''}${decidedOn ? `${who ? '' : ', decided'} on ${decidedOn}` : ''}`
}
/** What is stored beside the sentence: whatever is left out here, a person would agree to unseen. */
const besideIt = ({ folder, appliesTo, reason }: Pick<Change, 'folder' | 'appliesTo' | 'reason'>): string =>
  [
    appliesTo && ` It applies only to ${quoted(appliesTo)}.`,
    folder && ` Folder: ${quoted(folder)}.`,
    reason && ` Reason: ${quoted(reason)}.`,
  ]
    .filter(Boolean)
    .join('')
const STAYS_INTERNAL = ' It is internal: only the people it names read it. Others can at most notice that something internal exists.'
const WITHOUT_PROOF = ' No document shows it.'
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
  { key: 'reason', name: 'reason' },
  { key: 'folder', name: 'folder' },
  { key: 'appliesTo', name: 'part it applies to' },
]

const changesTo = (decision: DecisionView, change: Change): string[] =>
  FIELDS.flatMap(({ key, name }) => {
    const [before, after] = [decision[key], change[key]]
    if (after === undefined || after === before) return []
    return [`${name} ${before ? `from ${quoted(before)} ` : ''}to ${after === null ? 'nothing' : quoted(after)}`]
  })

const heldBeside = ({ alongside }: DecisionView, taken: readonly DecisionView[]): string => {
  const beside = alongside.filter(({ decisionId }) => !taken.some(({ id }) => id === decisionId))
  return beside.length === 0 ? '' : ` Already confirmed and still holding beside it: ${beside.map((one) => `${called(one)}${forPart(one.appliesTo)}`).join(', ')}.`
}

function answerInWords(decision: DecisionView, answer: DecisionAnswerRequest, nameOf: NameOf, taken: ReadonlyMap<string, DecisionView>): string {
  const about = `${called(decision)}${factsOf(decision, nameOf)}`
  if (answer.answer === 'no') return `${about}: no, nobody decided that. ${decision.standing === 'unconfirmed' && decision.question ? `The question ${quoted(decision.question)} is open again.` : 'It leaves the log.'}`
  const changes = changesTo(decision, answer)
  const with_ = changes.length > 0 ? ` It changes the ${changes.join(', the ')}.` : ''
  if (answer.answer === 'someone_else') {
    const decider = answer.decidedByUserId ? nameOf(answer.decidedByUserId) : (answer.decidedByName ?? 'somebody else')
    return `${about}: ${decider} decided it, not you.${with_}`
  }
  const added = (answer.replaces ?? []).flatMap((id) => taken.get(id.toLowerCase()) ?? []).filter(({ id }) => !decision.replaces.some((link) => link.decisionId === id))
  const earlier = [...decision.replaces.map(linked), ...added.map(called)]
  const replaces = earlier.length > 0 ? ` From then on it takes the place of ${earlier.join(', ')}.` : ''
  return `${about}: yes, it was decided so.${besideIt(decision)}${replaces}${heldBeside(decision, added)}${lyingWithStored(decision)}${decision.withoutProof ? WITHOUT_PROOF : ''}${decision.internal ? STAYS_INTERNAL : ''}${with_}`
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
  const taking = [...new Set(given.flatMap((one) => one.replaces ?? []).map((id) => id.toLowerCase()))]
  const [decisions, earlier, nameOf] = await Promise.all([
    decisionsAsked(session, projectId, given),
    decisionsAsked(session, projectId, taking.map((decisionId) => ({ decisionId }))),
    namesFor(session),
  ])
  const taken = new Map(earlier.map((decision) => [decision.id, decision]))
  return decisions.map((decision, index) => `- ${answerInWords(decision, given[index], nameOf, taken)}`).join('\n')
}

async function correction(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const change = correctDecisionSchema.parse(body)
  const [decision] = await decisionsAsked(session, projectId, [{ decisionId, revision: change.revision }])
  return `- ${called(decision)}, a correction of the ${changesTo(decision, change).join(', the ') || 'same words'}.`
}

const documentNames = (session: AuthorizedSession, projectId: string, documentIds: readonly string[]): Promise<string[]> =>
  Promise.all(documentIds.map((id) => nameToAttach(session, { organizationId: session.organizationId, projectId }, id)))

async function attachment(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { revision, documentIds = [], takeOff = [] } = setAttachedSchema.parse(body)
  const [[decision], added] = await Promise.all([decisionsAsked(session, projectId, [{ decisionId, revision }]), documentNames(session, projectId, documentIds)])
  const off = decision.sources.filter((source) => takeOff.includes(source.id)).map(({ documentName }) => (documentName === null ? 'a document the person may not open' : quoted(documentName)))
  return `- ${called(decision)}:${added.length > 0 ? ` attach ${added.map(quoted).join(', ')}.` : ''}${takeOff.length > 0 ? ` Take off ${off.join(', ') || 'a document that does not lie with it'}.` : ''}`
}

async function replacement(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { revision, replaces } = setReplacedSchema.parse(body)
  const [decision] = await decisionsAsked(session, projectId, [{ decisionId, revision }])
  const earlier = await decisionsAsked(session, projectId, replaces.map((id) => ({ decisionId: id })))
  return `- ${called(decision)} takes the place of ${earlier.map(called).join(', ') || 'nothing'}. Until now it took the place of ${listed(decision.replaces)}.`
}

async function newRecord(session: AuthorizedSession, projectId: string, body: unknown): Promise<string> {
  const { statement, open, replaces = [], internal, documentIds = [], source, ...given } = recordDecisionSchema.parse(body)
  const [earlier, nameOf, [saidIn], attached] = await Promise.all([
    decisionsAsked(session, projectId, replaces.map((decisionId) => ({ decisionId }))),
    namesFor(session),
    documentNames(session, projectId, source?.documentId ? [source.documentId] : []),
    documentNames(session, projectId, documentIds),
  ])
  const what = open ? `A question still to be decided: ${quoted(statement)}` : `A new decision: ${quoted(statement)}${factsOf(given, nameOf)}`
  const taking = earlier.length > 0 ? ` It takes the place of ${earlier.map(called).join(', ')}.` : ''
  const lying = lyingWith([
    ...(source ? [{ label: source.label ?? null, quote: source.quote ?? null, documentName: saidIn ?? null }] : []),
    ...attached.map((documentName) => ({ label: null, quote: null, documentName })),
  ])
  return `- ${what}.${besideIt(given)}${taking}${lying}${given.decidedByName && !saidIn && attached.length === 0 ? WITHOUT_PROOF : ''}${internal ? STAYS_INTERNAL : ''}`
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
