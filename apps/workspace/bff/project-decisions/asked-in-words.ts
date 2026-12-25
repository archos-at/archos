import 'server-only'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { onOneLine } from './one-line'
import { nameToAttach } from './sources'
import { confirmingWith, decisionsAsked, decisionsNamed, readersOnce, refuseReplacesPassedOn, replacedMovedOn, requireMayAnswer } from './service'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  recordDecisionSchema,
  renameDecisionFolderSchema,
  setAttachedSchema,
  setReplacedSchema,
  type DecisionAnswerRequest,
  type DecisionView,
  type LinkedDecision,
} from './wire'
import { DECISION_OPERATIONS, MOVE_FOLDER_OPERATION } from './operations'

/** More than this nobody reads before saying yes. */
export const MAX_ANSWERS_ASKED_AT_ONCE = 10

type Change = Partial<Pick<DecisionAnswerRequest, 'statement' | 'decidedOn' | 'decidedByUserId' | 'decidedByName'>> & {
  reason?: string | null
  folder?: string | null
  appliesTo?: string | null
}
type NameOf = (userId: string) => string

const quoted = (text: string): string => `"${onOneLine(text)}"`
const called = ({ number, statement }: Pick<DecisionView, 'number' | 'statement'>): string => `no. ${number} ${quoted(statement)}`
const forPart = (appliesTo: string | null | undefined): string => (appliesTo ? ` (only for ${quoted(appliesTo)})` : '')
const calledWithPart = (decision: Pick<DecisionView, 'number' | 'statement' | 'appliesTo'>): string => `${called(decision)}${forPart(decision.appliesTo)}`
type Earlier = ReadonlyMap<string, DecisionView>
const linkedIn =
  (earlier: Earlier) =>
  ({ decisionId, number, statement }: LinkedDecision): string => {
    const read = decisionId === null ? undefined : earlier.get(decisionId)
    if (read) return calledWithPart(read)
    return number === null || statement === null ? 'an internal decision the person may not read' : called({ number, statement })
  }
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
const staysInternal = (names: readonly string[]): string => ` It is internal: only ${names.join(', ')} read it. Others can at most notice that something internal exists.`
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
type Confirming = Awaited<ReturnType<typeof confirmingWith>>
/** Whether the yes makes it hold, by the rule that stores it. A sentence that was found, not told, is confirmed on its own. */
const holdsFrom = ({ status, askedUserId }: Confirming, nameOf: NameOf, found = false): string => {
  if (status === 'confirmed' && !found) return ' With this yes it holds.'
  const asked = askedUserId ? nameOf(askedUserId) : 'somebody'
  return ` It does not hold until ${asked} ${asked === 'you' ? 'confirm' : 'confirms'} it.`
}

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

const namedBeside = (names: readonly string[]): string => (names.length === 0 ? '' : ` It holds beside ${names.join(', ')}: from then on each names the other.`)
const heldBeside = ({ alongside }: DecisionView, settled: readonly DecisionView[]): string => {
  const beside = alongside.filter(({ decisionId }) => !settled.some(({ id }) => id === decisionId))
  return beside.length === 0 ? '' : ` Already confirmed and still holding beside it: ${beside.map(calledWithPart).join(', ')}.`
}

interface Around {
  readonly nameOf: NameOf
  readonly earlier: Earlier
  readonly confirming: Confirming | null
  readonly readersAfterwards: readonly string[] | null
}

const stillReplaced = ({ appliesTo }: DecisionView, { decisionId, confirmed }: LinkedDecision, earlier: Earlier): boolean => {
  const older = earlier.get(decisionId ?? '')
  return confirmed && (appliesTo === null || older === undefined || older.appliesTo?.toLowerCase() === appliesTo.toLowerCase())
}
const readFromThenOn = (readers: readonly string[]): string =>
  ` It is internal: from then on only ${readers.join(', ')} ${readers.length === 1 && readers[0] !== 'you' ? 'reads' : 'read'} it.${readers.includes('you') ? '' : ' You no longer read it then.'}`

function answerInWords(decision: DecisionView, answer: DecisionAnswerRequest, { nameOf, earlier, confirming, readersAfterwards: readers }: Around): string {
  if (answer.answer === 'no') {
    return `${called(decision)}${factsOf(decision, nameOf)}: no, nobody decided that. ${decision.standing === 'unconfirmed' && decision.question ? `The question ${quoted(decision.question)} is open again.` : 'It leaves the log.'}`
  }
  if (answer.answer === 'unsure') {
    return `${called(decision)}${factsOf(decision, nameOf)}: you cannot say whether that was decided. ${decision.createdByName ?? 'Whoever wrote it down'} is asked where it comes from. Until it is confirmed it does not hold.`
  }
  if (answer.answer === 'says_over') {
    const asked = decision.asksIfOver ?? 'Whoever leads the project'
    const reads = decision.internal && !decision.readByNames?.includes(asked) ? ` It is internal, and ${asked} reads it for as long as they are asked.` : ''
    return `${called(decision)}${factsOf(decision, nameOf)}: you say that it is over${answer.note ? `, because ${quoted(answer.note)}` : ''}. ${asked} is asked, and it goes on holding until they end it.${reads}`
  }
  if (answer.answer === 'still_holds') {
    return `${called(decision)}${factsOf(decision, nameOf)}: it still holds, though ${decision.saidOver?.byName ?? 'somebody'} said that it is over${decision.saidOver?.note ? `, because ${quoted(decision.saidOver.note)}` : ''}. Nobody is asked about it any more.`
  }
  if (answer.answer === 'outdated' && decision.standing === 'confirmed') {
    const newer = earlier.get(answer.replacedBy ?? '')
    const instead = newer ? ` ${calledWithPart(newer)} takes its place.` : ' Nothing recorded takes its place.'
    return `${called(decision)}${factsOf(decision, nameOf)}: it holds today and no longer does from now on.${instead}${besideIt(decision)} What it had replaced stays replaced.`
  }
  if (answer.answer === 'outdated') {
    const still = decision.replaces.filter(({ holds }) => holds)
    return `${called(decision)}${factsOf(decision, nameOf)}: it was decided so once and no longer holds. It is not confirmed, takes the place of nothing and stays in the log as history.${still.length > 0 ? ` Still holding: ${still.map(linkedIn(earlier)).join(', ')}.` : ''}`
  }
  if (answer.answer === 'take_back' && decision.standing === 'outdated') {
    return `${called(decision)}${factsOf(decision, nameOf)}: ending it was a mistake. It holds again, unless another decision still takes its place.${besideIt(decision)}`
  }
  if (answer.answer === 'take_back') {
    const freed = decision.replaces.filter(({ decisionId }) => earlier.get(decisionId ?? '')?.standing !== 'outdated' && !earlier.get(decisionId ?? '')?.replacedBy.some((newer) => newer.confirmed && newer.decisionId !== decision.id))
    const again = freed.length > 0 ? ` In its place holds again: ${freed.map(linkedIn(earlier)).join(', ')}.` : ''
    return `${called(decision)}${factsOf(decision, nameOf)}: your yes was a mistake. It no longer holds, and waits to be confirmed.${again}`
  }
  const added = (answer.replaces ?? []).flatMap((id) => earlier.get(id) ?? []).filter(({ id }) => !decision.replaces.some((link) => link.decisionId === id))
  const stays = (answer.beside ?? []).flatMap((id) => earlier.get(id) ?? [])
  const beside = [...decision.beside.filter(({ decisionId }) => ![...stays, ...added].some(({ id }) => id === decisionId)).map(linkedIn(earlier)), ...stays.map(calledWithPart)]
  const taking = [...decision.replaces.filter((link) => stillReplaced(decision, link, earlier)).map(linkedIn(earlier)), ...added.map(calledWithPart)]
  const changes = changesTo(decision, answer)
  const says = [
    besideIt(decision),
    taking.length > 0 && ` From then on it takes the place of ${taking.join(', ')}.`,
    namedBeside(beside),
    heldBeside(decision, [...added, ...stays]),
    lyingWithStored(decision),
  ]
  const change = changes.length > 0 && ` It changes the ${changes.join(', the ')}.`
  const internal = decision.readByNames && staysInternal(decision.readByNames)
  if (confirming === null) {
    const agreed = `${called(decision)}${factsOf(decision, nameOf)}: yes, it was decided so.`
    return [agreed, ...says, decision.withoutProof && WITHOUT_PROOF, internal, change].filter(Boolean).join('')
  }
  const deciderOf = (one: Pick<Change, 'decidedByUserId' | 'decidedByName'>) => (one.decidedByUserId ? nameOf(one.decidedByUserId) : one.decidedByName)
  const before = deciderOf(decision)
  const unproven = Boolean(answer.decidedByName) && !decision.sources.some(({ state }) => state !== null)
  const decider = `${called(decision)}: ${deciderOf(answer) ?? 'somebody else'} decided it${before && before !== deciderOf(answer) ? `, not ${before}` : ''}.`
  return [decider, holdsFrom(confirming, nameOf), ...says, unproven && WITHOUT_PROOF, readers && readFromThenOn(readers), change].filter(Boolean).join('')
}

const byId = (decisions: readonly DecisionView[]): Earlier => new Map(decisions.map((decision) => [decision.id, decision]))
const replacedIds = ({ replaces }: DecisionView): string[] => replaces.flatMap(({ decisionId }) => decisionId ?? [])

async function namesFor(session: AuthorizedSession): Promise<NameOf> {
  const directory = await loadOrganizationDirectory(session.organizationId)
  return (userId) => (userId === 'me' || userId === session.userId ? 'you' : (directory.get(userId)?.name ?? 'an unknown person'))
}

async function answers(session: AuthorizedSession, projectId: string, body: unknown): Promise<string> {
  const given = answerDecisionsSchema.parse(body).answers
  if (given.length > MAX_ANSWERS_ASKED_AT_ONCE) {
    throw new UnprocessableError(`Ask the person about at most ${MAX_ANSWERS_ASKED_AT_ONCE} decisions at once, so that they read each one.`, { field: 'answers' })
  }
  const decisions = await decisionsAsked(session, projectId, given)
  for (const [index, answer] of given.entries()) {
    requireMayAnswer(decisions[index], answer)
  }
  const [added, nameOf, confirming] = await Promise.all([
    decisionsAsked(session, projectId, [...new Set(given.flatMap((one) => [...(one.replaces ?? []), ...(one.beside ?? []), ...(one.replacedBy ? [one.replacedBy] : [])]))].map((decisionId) => ({ decisionId }))),
    namesFor(session),
    Promise.all(given.map(async (one) => (one.answer === 'someone_else' ? await confirmingWith(session, projectId, one) : null))),
  ])
  for (const [index, answer] of given.entries()) {
    const passedOn = confirming[index]?.status === 'unconfirmed'
    if (passedOn) refuseReplacesPassedOn(answer)
    const confirms = answer.answer === 'yes' || (answer.answer === 'someone_else' && !passedOn)
    if (confirms && !answer.replaces && decisions[index].replaces.some(({ confirmed }) => !confirmed)) throw replacedMovedOn()
  }
  const earlier = byId([...added, ...(await decisionsNamed(session, projectId, decisions.flatMap(replacedIds)))])
  const readers = await Promise.all(confirming.map(async (one, index) => (one ? await readersOnce(session, projectId, given[index].decisionId, one) : null)))
  return decisions
    .map((decision, index) => `- ${answerInWords(decision, given[index], { nameOf, earlier, confirming: confirming[index], readersAfterwards: readers[index]?.map(nameOf) ?? null })}`)
    .join('\n')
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
  const { revision, replaces, beside } = setReplacedSchema.parse(body)
  const [decision] = await decisionsAsked(session, projectId, [{ decisionId, revision }])
  const asked = async (ids: readonly string[] = []) => (await decisionsAsked(session, projectId, ids.map((id) => ({ decisionId: id })))).map(calledWithPart).join(', ') || 'nothing'
  const [next, stays, before] = await Promise.all([asked(replaces), asked(beside), decisionsNamed(session, projectId, replacedIds(decision))])
  const until = (links: readonly LinkedDecision[]) => links.map(linkedIn(byId(before))).join(', ') || 'nothing'
  return [
    `- ${calledWithPart(decision)}`,
    replaces && ` takes the place of ${next}. Until now it took the place of ${until(decision.replaces)}.`,
    beside && `${replaces ? ' It' : ''} holds beside ${stays}, and each names the other. Until now it was said to hold beside ${until(decision.beside)}.`,
  ]
    .filter(Boolean)
    .join('')
}

async function newRecord(session: AuthorizedSession, projectId: string, body: unknown): Promise<string> {
  const { statement, open, replaces = [], beside = [], internal, documentIds = [], source, ...given } = recordDecisionSchema.parse(body)
  const [earlier, stays, nameOf, [saidIn], attached, confirming] = await Promise.all([
    decisionsAsked(session, projectId, replaces.map((decisionId) => ({ decisionId }))),
    decisionsAsked(session, projectId, beside.map((decisionId) => ({ decisionId }))),
    namesFor(session),
    documentNames(session, projectId, source?.documentId ? [source.documentId] : []),
    documentNames(session, projectId, documentIds),
    open ? null : confirmingWith(session, projectId, given),
  ])
  const holds = confirming ? holdsFrom(confirming, nameOf, source?.quote !== undefined) : ''
  const what = open ? `A question still to be decided: ${quoted(statement)}` : `A new decision: ${quoted(statement)}${factsOf(given, nameOf)}`
  const taking = earlier.length > 0 ? ` It takes the place of ${earlier.map(calledWithPart).join(', ')}.` : ''
  const lying = lyingWith([
    ...(source ? [{ label: source.label ?? null, quote: source.quote ?? null, documentName: saidIn ?? null }] : []),
    ...attached.map((documentName) => ({ label: null, quote: null, documentName })),
  ])
  return `- ${what}.${holds}${besideIt(given)}${taking}${namedBeside(stays.map(calledWithPart))}${lying}${given.decidedByName && !saidIn && attached.length === 0 ? WITHOUT_PROOF : ''}${internal ? STAYS_INTERNAL : ''}`
}

async function decided(session: AuthorizedSession, projectId: string, decisionId: string, body: unknown): Promise<string> {
  const { statement, revision, ...given } = decideQuestionSchema.parse(body)
  const [[question], nameOf, confirming] = await Promise.all([
    decisionsAsked(session, projectId, [{ decisionId, revision }]),
    namesFor(session),
    confirmingWith(session, projectId, given),
  ])
  return `- The open question ${called(question)} is decided: ${quoted(statement)}${factsOf(given, nameOf)}.${holdsFrom(confirming, nameOf)}${besideIt({ ...question, ...given })}${question.internal ? STAYS_INTERNAL : ''}`
}

function folderMove(body: unknown): string {
  const { from, to } = renameDecisionFolderSchema.parse(body)
  const what = from === null ? 'Every decision that lies in no folder' : `Every decision in the folder ${quoted(from)}`
  return `- ${what} goes ${to === null ? 'out of it and lies in no folder' : `into the folder ${quoted(to)}, beside what lies there already`}. What came from where can then only be read decision by decision, in its history.`
}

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
    case MOVE_FOLDER_OPERATION:
      return folderMove(body)
    default:
      return null
  }
}
