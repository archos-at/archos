import 'server-only'
import { actingProposalId } from '@/lib/agent-api/acting-session'
import { callDecisionSource, requirePersonDecision } from '@/lib/agent-api/person-decision'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ConflictError, ForbiddenError, isApiError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import { confirmingOf, confirmerOrLead, type NamedDecider } from './confirming'
import { actorOf, deskOf, mayOf, movedOn, type Desk } from './desk'
import { onConfirmationAsked, onDecisionAnswered, onReturned, onSaidOver, keepAskedOf } from './notices'
import { NothingBesideError } from './pairs-repository'
import { viewIfReadable, viewOf, viewsOf } from './reading'
import {
  changeDecision,
  CoversMoreError,
  endedFor,
  findDecision,
  insertDecision,
  NothingToReplaceError,
  ReplacedMovedOnError,
  ReplacementNotHoldingError,
  NothingToTakeOffError,
  ReplacementCircleError,
  TooManyDecisionsError,
  TooManyDocumentsError,
  DecisionIdTakenError,
  type DecisionChanges,
  type SaidOver,
  type StandingDecision,
} from './repository'
import { keepMeaningOf } from './shared-log'
import { documentToAttach, liesRestricted, peopleNamed } from './sources'
import { askedWhetherOver } from './waiting-repository'
import { DECISION_REFUSAL, MAX_DECISION_DOCUMENTS, MAX_DECISIONS_PER_PROJECT, type DecisionAct } from './vocabulary'
import type {
  AnswerDecisionsRequest,
  AnsweredDecisions,
  CorrectDecisionRequest,
  DecideQuestionRequest,
  DecisionAnswerRequest,
  DecisionView,
  RecordDecisionRequest,
  SetAttachedRequest,
  SetReplacedRequest,
} from './wire'

const READS_AT_ONCE = 5

const byAgent = (): boolean => callDecisionSource() === 'agent'

/** A card the agent worded and a person pressed is still the agent's sentence, though the person's word. */
const wordedByAgent = (): boolean => byAgent() || actingProposalId() !== undefined


const wordsAlone = { documentId: null, documentName: null, documentKind: null, contentHash: null } as const

async function sourcesOf(desk: Desk, { source, documentIds = [] }: Pick<RecordDecisionRequest, 'source' | 'documentIds'>) {
  const said = source && {
    label: source.label ?? null,
    quote: source.quote ?? null,
    document: source.documentId ? await documentToAttach(desk.session, desk.scope, source.documentId) : null,
  }
  const others = [...new Set(documentIds.map((id) => id.toLowerCase()))].filter((id) => id !== source?.documentId?.toLowerCase())
  const attached = await inPool(others, READS_AT_ONCE, (id) => documentToAttach(desk.session, desk.scope, id))
  const restricted = await Promise.all([said?.document ?? null, ...attached].map((one) => liesRestricted(desk.scope, one?.folderId ?? null)))
  return {
    sources: [
      ...(said ? [{ label: said.label, quote: said.quote, ...(said.document?.source ?? wordsAlone) }] : []),
      ...attached.map((one) => ({ label: null, quote: null, ...one.source })),
    ],
    anyRestricted: restricted.includes(true),
  }
}


export const replacedMovedOn = () =>
  new ConflictError('What it was to replace was never confirmed in the end: that yes was taken back. Answer again and say with `replaces` what it takes the place of now, an empty list for nothing.', {
    field: 'replaces',
    reason: DECISION_REFUSAL.replacedMovedOn,
  })

function refuseReplacement(error: unknown): never {
  if (error instanceof NothingToReplaceError) {
    throw new UnprocessableError('Only a confirmed decision of this project can be replaced.', { field: 'replaces', reason: DECISION_REFUSAL.nothingToReplace })
  }
  if (error instanceof ReplacedMovedOnError) throw replacedMovedOn()
  if (error instanceof ReplacementNotHoldingError) {
    throw new UnprocessableError('Only a decision of this project that holds takes the place of another.', { field: 'replacedBy', reason: DECISION_REFUSAL.replacementNotHolding })
  }
  if (error instanceof NothingBesideError) {
    throw new UnprocessableError('Only a decision of this project that holds can hold beside another.', { field: 'beside', reason: DECISION_REFUSAL.nothingBeside })
  }
  if (error instanceof ReplacementCircleError) {
    throw new UnprocessableError('That earlier decision already replaces this one.', { field: 'replaces', reason: DECISION_REFUSAL.circle })
  }
  if (error instanceof CoversMoreError) {
    throw new UnprocessableError('A decision about one part of the project replaces only one about the same part. Beside one that covers more it simply stands: both hold.', {
      field: 'replaces',
      reason: DECISION_REFUSAL.coversMore,
    })
  }
  if (error instanceof DecisionIdTakenError) {
    throw new ConflictError('Another decision already has that id. Send a fresh one.', { reason: DECISION_REFUSAL.idTaken })
  }
  if (error instanceof TooManyDecisionsError) {
    throw new UnprocessableError(`A project keeps at most ${MAX_DECISIONS_PER_PROJECT} decisions.`, { reason: DECISION_REFUSAL.tooMany })
  }
  throw error
}

export async function recordDecision(session: AuthorizedSession, projectId: string, input: RecordDecisionRequest): Promise<{ decision: DecisionView }> {
  const desk = await deskOf(session, projectId, 'write')
  const kept = await sourcesOf(desk, input)
  if (kept.anyRestricted && input.internal === undefined) {
    throw new UnprocessableError('A document of it lies in a restricted folder. Say whether the project may read the decision: `internal` true or false.', {
      field: 'internal',
      reason: DECISION_REFUSAL.sayWhoReads,
    })
  }
  const internal = input.internal ?? false
  const readBesideTheSentence = actingProposalId() !== undefined
  const personSaysSo = !byAgent() && (input.source?.quote === undefined || readBesideTheSentence)
  const decided = input.open
    ? { status: 'open' as const, decidedByUserId: null, decidedByName: null, askedUserId: null, confirmedBy: null, confirmedAt: null }
    : await confirmingOf(session, projectId, input, { leads: desk.reader.leads, personSaysSo })
  const askedBefore = input.replaces ? await askedWhetherOver(desk.scope) : []
  const { row, repeated } = await insertDecision(
    {
      id: input.newDecisionId?.toLowerCase(),
      ...desk.scope,
      ...decided,
      statement: input.statement,
      question: input.open ? input.statement : null,
      folder: input.folder ?? null,
      appliesTo: input.appliesTo ?? null,
      decidedOn: input.open ? null : (input.decidedOn ?? null),
      reason: input.reason ?? null,
      internal,
      createdBy: session.userId,
      byAgent: wordedByAgent(),
    },
    { sources: kept.sources, replaces: input.replaces ?? [], beside: input.beside ?? [], reader: desk.reader, actor: actorOf(session) }
  ).catch(refuseReplacement)
  if (repeated) return { decision: await viewOf(desk, row.id) }
  captureServer({
    event: 'project_decision_recorded',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { project_id: projectId, status: row.status, internal, by_agent: row.byAgent, replaces: (input.replaces ?? []).length > 0, beside: (input.beside ?? []).length > 0, sourced: input.source !== undefined, documents: kept.sources.filter((one) => one.documentId !== null).length },
  })
  void keepMeaningOf(session.organizationId, row.id)
  if (row.status === 'unconfirmed') await onConfirmationAsked(row, session.userId)
  await recount(desk, askedBefore)
  return { decision: await viewOf(desk, row.id) }
}

export async function confirmingWith(session: AuthorizedSession, projectId: string, named: NamedDecider) {
  const { reader } = await deskOf(session, projectId, 'read')
  return confirmingOf(session, projectId, named, { leads: reader.leads, personSaysSo: true })
}

export async function readersOnce(session: AuthorizedSession, projectId: string, decisionId: string, confirming: Awaited<ReturnType<typeof confirmingWith>>): Promise<string[] | null> {
  const desk = await deskOf(session, projectId, 'read')
  const row = await currentAt(desk, decisionId)
  return row.internal ? [...new Set(peopleNamed({ ...row, ...confirming }).filter((userId) => userId !== null))] : null
}

export async function decisionsAsked(session: AuthorizedSession, projectId: string, at: readonly { decisionId: string; revision?: number }[]): Promise<DecisionView[]> {
  const desk = await deskOf(session, projectId, 'read')
  const rows = await inPool(at, READS_AT_ONCE, ({ decisionId, revision }) => currentAt(desk, decisionId, revision))
  return viewsOf(desk, rows, await loadOrganizationDirectory(desk.scope.organizationId))
}

export async function decisionsNamed(session: AuthorizedSession, projectId: string, decisionIds: readonly string[]): Promise<DecisionView[]> {
  const desk = await deskOf(session, projectId, 'read')
  const rows = await inPool(decisionIds, READS_AT_ONCE, (decisionId) => findDecision(desk.scope, decisionId, desk.reader))
  return viewsOf(desk, rows.filter((row) => row !== null), await loadOrganizationDirectory(desk.scope.organizationId))
}

async function currentAt(desk: Desk, decisionId: string, revision?: number): Promise<StandingDecision> {
  const row = await findDecision(desk.scope, decisionId, desk.reader)
  if (!row) throw new NotFoundError('No decision of this project has that id.')
  if (revision !== undefined && row.revision !== revision) throw movedOn()
  return row
}

const keepWaiting = async ({ scope }: Desk, { askedUserId, writtenBy, returnedAt }: ProjectDecisionRow): Promise<void> => {
  for (const userId of [askedUserId, returnedAt && writtenBy]) if (userId) await keepAskedOf(scope, userId)
}

const recount = async ({ scope }: Desk, asked: readonly string[]): Promise<void> => {
  for (const userId of asked) await keepAskedOf(scope, userId)
}

interface With {
  readonly replaces?: readonly string[] | 'nothing-any-more'
  readonly adds?: readonly string[]
  readonly beside?: readonly string[]
  readonly saidOver?: SaidOver
  readonly endedFor?: string
}

async function change(
  desk: Desk,
  row: ProjectDecisionRow,
  act: DecisionAct,
  changes: DecisionChanges,
  { replaces, adds, beside, saidOver, endedFor: newerId }: With = {}
): Promise<void> {
  const replaced = replaces && (replaces === 'nothing-any-more' ? replaces : { replaces, reader: desk.reader })
  const confirms = act === 'confirmed' ? { adds, reader: desk.reader } : undefined
  const askedBefore = saidOver ? [] : await askedWhetherOver(desk.scope)
  const done = await changeDecision(row, act, actorOf(desk.session), changes, {
    replaced,
    confirms,
    beside: beside && { beside, reader: desk.reader, whole: !confirms },
    saidOver,
    endedFor: newerId ? { newerId, reader: desk.reader } : undefined,
    reader: desk.reader,
  }).catch(refuseReplacement)
  if (!done) throw movedOn()
  await recount(desk, askedBefore)
  if (changes.statement !== undefined) void keepMeaningOf(row.organizationId, row.id)
}

const notYoursToCorrect = () =>
  new ForbiddenError('A confirmed decision is corrected by the person who confirmed it, any other by its author or the person asked. If something else was decided, record a new decision that replaces it.', {
    reason: DECISION_REFUSAL.notCorrectable,
  })

export async function correctDecision(
  session: AuthorizedSession,
  projectId: string,
  decisionId: string,
  { revision, folder, appliesTo, ...input }: CorrectDecisionRequest
): Promise<{ decision: DecisionView }> {
  const desk = await deskOf(session, projectId, 'write')
  const row = await currentAt(desk, decisionId, revision)
  const may = mayOf(row, desk)
  const corrects = [appliesTo, ...Object.values(input)].some((value) => value !== undefined)
  if (corrects ? !may.correct : !may.sort) throw notYoursToCorrect()
  if (corrects && row.status === 'confirmed') requirePersonDecision('Correcting a confirmed decision')
  await change(desk, row, 'corrected', {
    ...input,
    ...(row.status === 'open' && input.statement !== undefined && { question: input.statement }),
    ...(folder !== undefined && { folder }),
    ...(appliesTo !== undefined && { appliesTo }),
  })
  if (row.status === 'unconfirmed') await keepWaiting(desk, row)
  return { decision: await viewOf(desk, decisionId) }
}

export async function decideQuestion(
  session: AuthorizedSession,
  projectId: string,
  decisionId: string,
  input: DecideQuestionRequest
): Promise<{ decision: DecisionView }> {
  const desk = await deskOf(session, projectId, 'write')
  const row = await currentAt(desk, decisionId, input.revision)
  if (row.status !== 'open') throw new ConflictError('This is not an open question.', { reason: DECISION_REFUSAL.notOpen })
  const decided = await confirmingOf(session, projectId, input, { leads: desk.reader.leads, personSaysSo: !byAgent() })
  await change(desk, row, 'decided', {
    ...decided,
    byAgent: wordedByAgent(),
    statement: input.statement,
    decidedOn: input.decidedOn ?? null,
    ...(input.reason !== undefined && { reason: input.reason }),
  })
  if (decided.status === 'unconfirmed') await onConfirmationAsked({ ...row, ...decided, writtenBy: session.userId, statement: input.statement }, session.userId)
  return { decision: await viewOf(desk, decisionId) }
}

export async function setReplaced(
  session: AuthorizedSession,
  projectId: string,
  decisionId: string,
  input: SetReplacedRequest
): Promise<{ decision: DecisionView }> {
  const desk = await deskOf(session, projectId, 'write')
  const row = await currentAt(desk, decisionId, input.revision)
  if (row.status !== 'confirmed' && row.status !== 'unconfirmed') {
    throw new ConflictError('Only a decision replaces another.', { reason: DECISION_REFUSAL.nothingToReplace })
  }
  if (!mayOf(row, desk).replace) throw notYoursToCorrect()
  if (row.status === 'confirmed') requirePersonDecision('Saying what a confirmed decision replaces or what holds beside it')
  await change(desk, row, input.replaces ? 'replaces_set' : 'beside_set', {}, { replaces: input.replaces, beside: input.beside })
  return { decision: await viewOf(desk, decisionId) }
}

function refuseAttached(error: unknown): never {
  if (error instanceof NothingToTakeOffError) {
    throw new UnprocessableError('No document with that id lies with this decision.', { field: 'takeOff', reason: DECISION_REFUSAL.nothingToTakeOff })
  }
  if (error instanceof TooManyDocumentsError) {
    throw new UnprocessableError(`At most ${MAX_DECISION_DOCUMENTS} documents lie with a decision.`, { field: 'documentIds', reason: DECISION_REFUSAL.tooManyDocuments })
  }
  throw error
}

/** The sentence stays as it was agreed to, so nobody is asked again; what was added later says so. */
export async function setAttached(
  session: AuthorizedSession,
  projectId: string,
  decisionId: string,
  { revision, documentIds = [], takeOff = [] }: SetAttachedRequest
): Promise<{ decision: DecisionView }> {
  const desk = await deskOf(session, projectId, 'write')
  const row = await currentAt(desk, decisionId, revision)
  if (!mayOf(row, desk).attach) throw new ConflictError('This was not decided after all: nothing is attached to it any more.', { reason: DECISION_REFUSAL.nothingToAttachTo })
  const { sources } = await viewOf(desk, decisionId)
  const off = sources.filter((source) => takeOff.some((id) => id.toLowerCase() === source.id))
  if (off.some((source) => source.state !== null && source.quote === null && !source.mayTakeOff)) {
    throw new ForbiddenError('Whoever attached it, whoever confirmed the decision or a project lead takes it off.', { reason: DECISION_REFUSAL.notYoursToTakeOff })
  }
  if (row.status === 'confirmed') requirePersonDecision('Changing what lies with a confirmed decision')
  const { sources: add } = await sourcesOf(desk, { documentIds })
  const lies = new Set(sources.flatMap((source) => (source.state === 'here' && !takeOff.includes(source.id) ? [source.documentId] : [])))
  const attached = { add: add.filter((source) => !lies.has(source.documentId)), takeOff: takeOff.map((id) => id.toLowerCase()) }
  if (attached.add.length === 0 && attached.takeOff.length === 0) return { decision: await viewOf(desk, decisionId) }
  const done = await changeDecision(row, 'attachments_set', actorOf(session), {}, { attached }).catch(refuseAttached)
  if (!done) throw movedOn()
  return { decision: await viewOf(desk, decisionId) }
}

const notYoursToAnswer = () => new ForbiddenError('Another person is asked about this.', { reason: DECISION_REFUSAL.notYours })

async function deny(desk: Desk, row: StandingDecision): Promise<void> {
  const reopens = row.status === 'unconfirmed' && row.question !== null
  await change(
    desk,
    row,
    'denied',
    reopens
      ? { status: 'open', statement: row.question!, decidedByUserId: null, decidedByName: null, decidedOn: null, askedUserId: null }
      : { status: 'not_decided' },
    reopens ? { replaces: 'nothing-any-more' } : {}
  )
}

async function outdate(desk: Desk, row: StandingDecision, replacedBy: string | undefined): Promise<void> {
  if (row.status !== 'confirmed') return change(desk, row, 'outdated', { status: 'outdated' }, { replaces: 'nothing-any-more' })
  await change(desk, row, 'outdated', { status: 'outdated' }, { endedFor: replacedBy })
  const newer = replacedBy ? await findDecision(desk.scope, replacedBy, desk.reader) : null
  if (newer) await onDecisionAnswered(newer, 'replaces_another', desk.session.userId)
}

export function refuseReplacesPassedOn({ replaces, beside }: AskedAnswer): void {
  if (replaces === undefined && beside === undefined) return
  const field = replaces === undefined ? 'beside' : 'replaces'
  throw new UnprocessableError(`This passes the question on. What it replaces and what holds beside it is said with the yes of whoever is asked next: leave \`${field}\` out.`, { field, reason: DECISION_REFUSAL.nothingToReplace })
}

async function sendBack(desk: Desk, row: StandingDecision): Promise<void> {
  await change(desk, row, 'returned', {})
  await onReturned(row, desk.session.userId)
}

type AskedAnswer = Pick<DecisionAnswerRequest, 'answer' | 'replaces' | 'beside' | 'replacedBy'>

export function requireMayAnswer({ may, standing }: Pick<DecisionView, 'standing'> & { may: Omit<DecisionView['may'], 'remind'> }, { answer, replaces, beside, replacedBy }: AskedAnswer): void {
  if (answer === 'take_back') {
    if (!may.takeBack) throw notYoursToAnswer()
    return
  }
  if (answer === 'says_over') {
    if (may.sayOver) return
    throw new ForbiddenError('Whoever writes in the project says this once, about a decision that holds and that they cannot end themselves with `outdated`.', { reason: DECISION_REFUSAL.notYours })
  }
  if (answer === 'still_holds') {
    if (!may.stillHolds) throw notYoursToAnswer()
    return
  }
  if (answer === 'outdated' && standing === 'confirmed') {
    if (!may.outdate) throw notYoursToAnswer()
    if (replacedBy !== undefined && !may.sort) throw notYoursToCorrect()
    return
  }
  if (replacedBy !== undefined) {
    throw new UnprocessableError('Nothing takes the place of a decision that was never confirmed: leave `replacedBy` out.', { field: 'replacedBy', reason: DECISION_REFUSAL.nothingToReplace })
  }
  if (standing !== 'unconfirmed' && !(standing === 'open' && answer === 'no')) {
    throw new ConflictError('Nothing is asked about this decision any more.', { reason: DECISION_REFUSAL.notWaiting })
  }
  const mayToo = { unsure: false, no: may.withdraw, someone_else: may.putRight, yes: false, outdated: false }[answer]
  if (answer === 'unsure' ? !may.unsure : !may.answer && !mayToo) throw notYoursToAnswer()
  if ((replaces?.length || beside?.length) && !may.replace) throw notYoursToCorrect()
}

async function takeBack(desk: Desk, row: StandingDecision): Promise<DecisionView> {
  if (row.status === 'outdated') {
    const newerId = await endedFor(row.organizationId, row.id)
    if (newerId && !desk.writes) throw notYoursToCorrect()
    await change(desk, row, 'held_again', { status: 'confirmed' }, { endedFor: newerId })
    const now = await findDecision(desk.scope, row.id, desk.reader)
    if (now?.standing === 'confirmed') await onDecisionAnswered(row, 'held_again', desk.session.userId)
    return viewOf(desk, row.id)
  }
  await change(desk, row, 'taken_back', { status: 'unconfirmed', confirmedBy: null, confirmedAt: null })
  await onDecisionAnswered(row, 'taken_back', desk.session.userId)
  await onConfirmationAsked(row, desk.session.userId)
  return viewOf(desk, row.id)
}

async function sayOver(desk: Desk, row: StandingDecision, note: string | undefined): Promise<void> {
  const askedUserId = await confirmerOrLead(desk.session, desk.scope.projectId, row.confirmedBy)
  await change(desk, row, 'said_over', {}, { saidOver: { askedUserId, note } })
  await onSaidOver(row, askedUserId, desk.session.userId, note)
}

/** Null for an internal decision passed on to somebody else: whoever is no longer named in it does not read it. */
async function answerOne(desk: Desk, answer: DecisionAnswerRequest): Promise<DecisionView | null> {
  const { session, scope } = desk
  const row = await currentAt(desk, answer.decisionId, answer.revision)
  requireMayAnswer({ may: mayOf(row, desk), standing: row.standing }, answer)
  if (answer.answer === 'take_back') return takeBack(desk, row)
  if (answer.answer === 'yes') {
    await change(
      desk,
      row,
      'confirmed',
      {
        status: 'confirmed',
        confirmedBy: session.userId,
        confirmedAt: new Date(),
        ...(answer.statement !== undefined && { statement: answer.statement }),
        ...(answer.decidedOn !== undefined && { decidedOn: answer.decidedOn }),
      },
      { adds: answer.replaces, beside: answer.beside }
    )
    await onDecisionAnswered(row, 'confirmed', session.userId)
  } else if (answer.answer === 'no') {
    await deny(desk, row)
    await onDecisionAnswered(row, 'denied', session.userId)
  } else if (answer.answer === 'unsure') {
    await sendBack(desk, row)
  } else if (answer.answer === 'says_over') {
    await sayOver(desk, row, answer.note)
  } else if (answer.answer === 'still_holds') {
    await change(desk, row, 'still_holds', {})
    await onDecisionAnswered(row, 'still_holds', session.userId)
  } else if (answer.answer === 'outdated') {
    await outdate(desk, row, answer.replacedBy)
    await onDecisionAnswered(row, 'outdated', session.userId)
  } else {
    const decided = await confirmingOf(session, scope.projectId, answer, { leads: desk.reader.leads, personSaysSo: true })
    if (decided.status === 'unconfirmed') refuseReplacesPassedOn(answer)
    await change(desk, row, decided.status === 'confirmed' ? 'confirmed' : 'passed_on', {
      ...decided,
      ...(answer.statement !== undefined && { statement: answer.statement }),
      ...(answer.decidedOn !== undefined && { decidedOn: answer.decidedOn }),
    }, { adds: answer.replaces, beside: answer.beside })
    if (decided.status === 'unconfirmed') await onConfirmationAsked({ ...row, ...decided, statement: answer.statement ?? row.statement }, session.userId)
    await onDecisionAnswered(row, decided.status === 'confirmed' ? 'confirmed' : 'passed_on', session.userId)
  }
  if (answer.answer !== 'says_over') await keepWaiting(desk, row)
  captureServer({
    event: 'project_decision_answered',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { project_id: scope.projectId, answer: answer.answer, in_place_of_asked: row.askedUserId !== session.userId },
  })
  return viewIfReadable(desk, answer.decisionId)
}

const reasonOf = (error: { details?: unknown; code: string }): string => {
  const { details } = error
  return details && typeof details === 'object' && 'reason' in details && typeof details.reason === 'string' ? details.reason : error.code
}

export async function answerDecisions(session: AuthorizedSession, projectId: string, { answers }: AnswerDecisionsRequest): Promise<AnsweredDecisions> {
  const desk = await deskOf(session, projectId, 'answer')
  const answered: AnsweredDecisions['answered'] = []
  for (const answer of answers) {
    try {
      answered.push({ decisionId: answer.decisionId, decision: await answerOne(desk, answer), refused: null })
    } catch (error) {
      if (!isApiError(error) || answers.length === 1) throw error
      answered.push({ decisionId: answer.decisionId, decision: null, refused: reasonOf(error) })
    }
  }
  return { answered }
}
