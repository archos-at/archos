import 'server-only'
import { actingProposalId } from '@/lib/agent-api/acting-session'
import { callDecisionSource, requirePersonDecision } from '@/lib/agent-api/person-decision'
import { captureServer } from '@/lib/analytics/posthog-server'
import { nextOffsetCursor, offsetPageOf } from '@/lib/api/offset-page'
import { ConflictError, ForbiddenError, isApiError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, readableFolderIdsFor } from '@/lib/authz/folder-access'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { ProjectDecisionEventRow, ProjectDecisionRow, ProjectDecisionSourceRow } from '@/lib/db/schema/project-decisions'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { resolveTopic } from '@/lib/memory-topics/topic'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { inPool } from '@/lib/utils/in-pool'
import { holdingAlongside } from './alongside'
import { confirmingOf } from './confirming'
import { onConfirmationAsked, onDecisionAnswered, keepAskedOf, promisesIn } from './notices'
import {
  changeDecision,
  countParts,
  findDecision,
  insertDecision,
  listDecisionEvents,
  listDecisionRows,
  listDecisionTopics,
  listHolding,
  listWithheldDecisions,
  NothingToReplaceError,
  NothingToTakeOffError,
  ReplacementCircleError,
  replacementsAround,
  TooManyDecisionsError,
  TooManyDocumentsError,
  DecisionIdTakenError,
  type DecisionActor,
  type DecisionChanges,
  type DecisionReader,
  type DecisionScope,
  linkedDecisions,
  type LinkedRow,
  type Replaced,
  type StandingDecision,
} from './repository'
import { keepMeaningOf } from './shared-log'
import { documentToAttach, restrictedFolder, seenSources, sourceView, type SourceReader } from './sources'
import { listDecisionSources } from './sources-repository'
import { DECISION_REFUSAL, MAX_DECISION_DOCUMENTS, MAX_DECISIONS_PER_PROJECT, type DecisionAct } from './vocabulary'
import { partTaken } from './wire'
import type {
  AnswerDecisionsRequest,
  AnsweredDecisions,
  CorrectDecisionRequest,
  DecideQuestionRequest,
  DecisionAnswerRequest,
  DecisionDetail,
  DecisionList,
  DecisionView,
  LinkedDecision,
  ListDecisionsQuery,
  RecordDecisionRequest,
  SetAttachedRequest,
  SetReplacedRequest,
} from './wire'

const READS_AT_ONCE = 5

type Directory = ReadonlyMap<string, DirectoryPerson>

export interface Desk {
  readonly session: AuthorizedSession
  readonly scope: DecisionScope
  readonly reader: DecisionReader
  readonly closed: boolean
  readonly writes: boolean
}

const nameOf = (directory: Directory, userId: string | null): string | null => (userId ? (directory.get(userId)?.name ?? null) : null)

export async function deskOf(session: AuthorizedSession, projectId: string, need: 'read' | 'write' | 'answer'): Promise<Desk> {
  const access = await requireProjectAccess(session, projectId, need === 'write' ? DOCUMENT_WRITE_PERMISSIONS : 'project:view')
  if (need === 'answer') {
    if (access.closed) await requireProjectAccess(session, projectId, DOCUMENT_WRITE_PERMISSIONS)
    requirePersonDecision('Confirming, passing on or denying a decision')
  }
  const { organizationId, userId } = session
  return {
    session,
    scope: { organizationId, projectId },
    reader: {
      userId,
      leads: access.role === 'project-admin',
      readableFolderIds: await readableFolderIdsFor(organizationId, projectId, await clearanceOf(session, projectId)),
    },
    closed: access.closed,
    writes: !access.closed && access.role !== 'project-viewer',
  }
}

const byAgent = (): boolean => callDecisionSource() === 'agent'

export const actorOf = (session: AuthorizedSession): DecisionActor => ({ userId: session.userId, source: callDecisionSource() })
/** A card the agent worded and a person pressed is still the agent's sentence, though the person's word. */
const wordedByAgent = (): boolean => byAgent() || actingProposalId() !== undefined

const movedOn = () => new ConflictError('Somebody changed this decision a moment ago. Read it again.', { reason: DECISION_REFUSAL.moved })

const onDay = (at: Date | null): string | null => (at ? calendarDayIn(OFFICE_TIME_ZONE, at) : null)
/** Whoever wrote it down waits for the answer, and so does whoever leads the project. */
export const waitsForAnother = (row: ProjectDecisionRow, { reader, writes }: Desk): boolean =>
  writes && row.status === 'unconfirmed' && row.askedUserId !== reader.userId && (row.createdBy === reader.userId || reader.leads)

function mayOf(row: StandingDecision, { reader, closed, writes }: Desk): Omit<DecisionView['may'], 'remind'> {
  const { userId, leads } = reader
  const waits = !closed && row.status === 'unconfirmed' && (row.askedUserId === userId || leads)
  const withdraws = writes && ((row.status === 'open' && (row.createdBy === userId || leads)) || (row.status === 'unconfirmed' && row.createdBy === userId))
  const corrects: readonly (string | null)[] = { open: [row.createdBy], unconfirmed: [row.createdBy, row.askedUserId], confirmed: [row.confirmedBy], not_decided: [] }[row.status]
  const correct = writes && corrects.includes(userId)
  return {
    answer: waits,
    withdraw: withdraws,
    correct,
    sort: writes && row.status !== 'not_decided',
    decide: writes && row.status === 'open',
    replace: (correct || (writes && leads)) && (row.status === 'unconfirmed' || row.status === 'confirmed'),
    attach: writes && row.status !== 'not_decided',
  }
}

function linkTo(linked: ReadonlyMap<string, LinkedRow>, decisionId: string, onlyFor: string | null): LinkedDecision {
  const other = linked.get(decisionId)
  return other?.readable
    ? { decisionId, number: other.number, statement: other.statement, onlyFor, confirmed: other.confirmed }
    : { decisionId: null, number: null, statement: null, onlyFor: null, confirmed: other?.confirmed ?? false }
}

const sourceReaderOf = ({ reader, writes }: Desk, directory: Directory): SourceReader => ({
  userId: reader.userId,
  leads: reader.leads,
  writes,
  nameOf: (userId) => nameOf(directory, userId),
})

async function viewsOf(desk: Desk, rows: readonly StandingDecision[], directory: Directory): Promise<DecisionView[]> {
  const ids = rows.map((row) => row.id)
  const [{ links, linked }, sources] = await Promise.all([replacementsAround(desk.scope, ids, desk.reader), listDecisionSources(desk.scope, ids)])
  const waiting = rows.filter((row) => row.status === 'unconfirmed')
  const [seen, promises, holding] = await Promise.all([
    seenSources(desk.session, desk.scope, sources),
    waiting.some((row) => waitsForAnother(row, desk)) ? promisesIn(desk.scope) : new Map<string, Date>(),
    waiting.length > 0 ? listHolding(desk.scope, desk.reader) : [],
  ])
  const beside = holdingAlongside(
    waiting.map((row) => ({ ...row, replaces: links.filter((link) => link.decisionId === row.id).map((link) => link.replacesId) })),
    holding
  )
  const today = onDay(new Date())
  const reminding = (row: StandingDecision): Pick<DecisionView, 'remindedAt' | 'promisedFor'> & { remind: boolean } => {
    if (!waitsForAnother(row, desk)) return { remindedAt: null, promisedFor: null, remind: false }
    const promise = promises.get(row.askedUserId ?? '')
    return { remindedAt: row.remindedAt?.toISOString() ?? null, promisedFor: promise?.toISOString() ?? null, remind: !promise && onDay(row.remindedAt) !== today }
  }
  const reader = sourceReaderOf(desk, directory)
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    statement: row.statement,
    question: row.question,
    topic: row.topic,
    appliesTo: row.appliesTo,
    standing: row.standing,
    decidedByUserId: row.decidedByUserId,
    decidedByName: row.decidedByName ?? nameOf(directory, row.decidedByUserId),
    decidedOn: row.decidedOn,
    basis: row.basis,
    reason: row.reason,
    askedUserId: row.status === 'unconfirmed' ? row.askedUserId : null,
    askedName: row.status === 'unconfirmed' ? nameOf(directory, row.askedUserId) : null,
    confirmedByUserId: row.confirmedBy,
    confirmedByName: nameOf(directory, row.confirmedBy),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    internal: row.internal,
    teamStatement: row.teamStatement,
    replaces: links.filter((link) => link.decisionId === row.id).map((link) => linkTo(linked, link.replacesId, link.onlyFor)),
    replacedBy: links.filter((link) => link.replacesId === row.id).map((link) => linkTo(linked, link.decisionId, link.onlyFor)),
    sources: sources.filter((source) => source.decisionId === row.id).map((source) => sourceView(source, seen.get(source.id)!, row, reader)),
    revision: row.revision,
    createdByName: nameOf(directory, row.createdBy),
    byAgent: row.byAgent,
    createdAt: row.createdAt.toISOString(),
    alongside: (beside.get(row.id) ?? []).map(({ id, ...one }) => ({ decisionId: id, ...one })),
    remindedAt: reminding(row).remindedAt,
    promisedFor: reminding(row).promisedFor,
    may: { ...mayOf(row, desk), remind: reminding(row).remind },
    waitsForMe: row.status === 'unconfirmed' && row.askedUserId === desk.reader.userId,
  }))
}

async function viewIfReadable(desk: Desk, decisionId: string): Promise<DecisionView | null> {
  const row = await findDecision(desk.scope, decisionId, desk.reader)
  if (!row) return null
  const [view] = await viewsOf(desk, [row], await loadOrganizationDirectory(desk.scope.organizationId))
  return view
}

async function viewOf(desk: Desk, decisionId: string): Promise<DecisionView> {
  const view = await viewIfReadable(desk, decisionId)
  if (!view) throw new NotFoundError()
  return view
}

export async function listDecisions(session: AuthorizedSession, projectId: string, query: ListDecisionsQuery): Promise<DecisionList> {
  const desk = await deskOf(session, projectId, 'read')
  const page = offsetPageOf(query)
  const filter = { standing: query.standing, topic: query.topic, words: query.query, askedUserId: query.waitingForMe ? session.userId : undefined }
  const [rows, topics, withheld, directory] = await Promise.all([
    listDecisionRows(desk.scope, desk.reader, filter, page),
    listDecisionTopics(desk.scope, desk.reader),
    page.offset === 0 ? listWithheldDecisions(desk.scope, desk.reader) : [],
    loadOrganizationDirectory(session.organizationId),
  ])
  return {
    decisions: await viewsOf(desk, rows.slice(0, page.limit), directory),
    nextCursor: nextOffsetCursor(page, rows.length),
    hints: withheld.map((row) => ({ topic: row.topic, teamStatement: row.teamStatement, askName: nameOf(directory, row.confirmedBy ?? row.createdBy) })),
    topics,
    mayRecord: desk.writes,
    leads: desk.reader.leads,
  }
}

function eventView(
  event: ProjectDecisionEventRow,
  linked: ReadonlyMap<string, LinkedRow>,
  directory: Directory,
  sources: readonly { row: ProjectDecisionSourceRow; name: string | null }[]
): DecisionDetail['history'][number] {
  const { fields = {}, replaces = [] } = event.before ?? {}
  const named = (at: (row: ProjectDecisionSourceRow) => number | null) =>
    event.act === 'attachments_set' ? sources.filter(({ row }) => row.documentName !== null && at(row) === event.revision).map(({ name }) => name) : []
  return {
    act: event.act,
    byName: nameOf(directory, event.actorUserId),
    byAgent: event.decisionSource === 'agent',
    source: event.decisionSource,
    at: event.createdAt.toISOString(),
    before: Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, /(UserId|confirmedBy)$/.test(field) ? nameOf(directory, value) : value])),
    replacedBefore: replaces.map((one) => linkTo(linked, one.decisionId, one.onlyFor)),
    attached: named((row) => row.addedRevision),
    takenOff: named((row) => row.removedRevision),
  }
}

export async function readDecision(session: AuthorizedSession, projectId: string, decisionId: string): Promise<DecisionDetail> {
  const desk = await deskOf(session, projectId, 'read')
  const row = await findDecision(desk.scope, decisionId, desk.reader)
  if (!row) throw new NotFoundError()
  const [events, everAttached, directory] = await Promise.all([
    listDecisionEvents(session.organizationId, decisionId),
    listDecisionSources(desk.scope, [decisionId], 'ever'),
    loadOrganizationDirectory(session.organizationId),
  ])
  const replacedOnce = [...new Set(events.flatMap((event) => (event.before?.replaces ?? []).map((one) => one.decisionId)))]
  const [[decision], seen, linked] = await Promise.all([
    viewsOf(desk, [row], directory),
    seenSources(session, desk.scope, everAttached),
    linkedDecisions(desk.scope, replacedOnce, desk.reader),
  ])
  const reader = sourceReaderOf(desk, directory)
  const sources = everAttached.map((source) => ({ row: source, name: sourceView(source, seen.get(source.id)!, row, reader).documentName }))
  return { decision, history: events.map((event) => eventView(event, linked, directory, sources)) }
}

const wordsAlone = { documentId: null, documentName: null, documentKind: null, contentHash: null } as const

/** Where it was said, and what lies with it: a document already named as the place is not listed a second time. */
async function sourcesOf(desk: Desk, { source, documentIds = [] }: Pick<RecordDecisionRequest, 'source' | 'documentIds'>) {
  const said = source && {
    label: source.label ?? null,
    quote: source.quote ?? null,
    document: source.documentId ? await documentToAttach(desk.session, desk.scope, source.documentId) : null,
  }
  const others = [...new Set(documentIds.map((id) => id.toLowerCase()))].filter((id) => id !== source?.documentId?.toLowerCase())
  const attached = await inPool(others, READS_AT_ONCE, (id) => documentToAttach(desk.session, desk.scope, id))
  const [saidIn, ...lyingIn] = await Promise.all([said?.document ?? null, ...attached].map((one) => restrictedFolder(desk.scope, one?.folderId ?? null)))
  return {
    sources: [
      ...(said ? [{ label: said.label, quote: said.quote, ...(said.document?.source ?? wordsAlone) }] : []),
      ...attached.map((one) => ({ label: null, quote: null, ...one.source })),
    ],
    saidIn,
    anyRestricted: saidIn !== null || lyingIn.some((folderId) => folderId !== null),
  }
}

const topicFor = async ({ scope, reader }: Desk, topic: string | null | undefined): Promise<string | null> =>
  topic ? resolveTopic(topic, await listDecisionTopics(scope, reader)) : null

/** One spelling for a part of the project, whoever types it. */
const partFor = async ({ scope, reader }: Desk, part: string | null | undefined): Promise<string | null> => {
  if (!part) return null
  const folded = part.toLocaleLowerCase('de')
  return (await countParts(scope, reader)).find(({ name }) => name.toLocaleLowerCase('de') === folded)?.name ?? part
}

/** What is left open is read off the two decisions: one about a part takes only that part from one that covers more. */
export async function partsReplaced(desk: Desk, replaces: SetReplacedRequest['replaces'], appliesTo: string | null): Promise<Replaced[]> {
  return inPool(replaces, READS_AT_ONCE, async ({ decisionId, onlyFor }) => {
    if (onlyFor !== undefined || appliesTo === null) return { decisionId, onlyFor: await partFor(desk, onlyFor) }
    return { decisionId, onlyFor: partTaken(onlyFor, appliesTo, await findDecision(desk.scope, decisionId, desk.reader)) }
  })
}

function refuseReplacement(error: unknown): never {
  if (error instanceof NothingToReplaceError) {
    throw new UnprocessableError('Only a confirmed decision of this project can be replaced.', { field: 'replaces', reason: DECISION_REFUSAL.nothingToReplace })
  }
  if (error instanceof ReplacementCircleError) {
    throw new UnprocessableError('That earlier decision already replaces this one.', { field: 'replaces', reason: DECISION_REFUSAL.circle })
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
  const appliesTo = await partFor(desk, input.appliesTo)
  const { row, repeated } = await insertDecision(
    {
      id: input.newDecisionId?.toLowerCase(),
      ...desk.scope,
      ...decided,
      statement: input.statement,
      question: input.open ? input.statement : null,
      teamStatement: input.teamStatement ?? null,
      topic: await topicFor(desk, input.topic),
      appliesTo,
      decidedOn: input.open ? null : (input.decidedOn ?? null),
      basis: input.open ? null : (input.basis ?? null),
      reason: input.reason ?? null,
      internal,
      restrictedFolderIds: internal && kept.saidIn ? [kept.saidIn] : null,
      createdBy: session.userId,
      byAgent: wordedByAgent(),
    },
    { sources: kept.sources, replaces: await partsReplaced(desk, input.replaces ?? [], appliesTo), reader: desk.reader, actor: actorOf(session) }
  ).catch(refuseReplacement)
  if (repeated) return { decision: await viewOf(desk, row.id) }
  captureServer({
    event: 'project_decision_recorded',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { project_id: projectId, status: row.status, internal, by_agent: row.byAgent, replaces: (input.replaces ?? []).length > 0, sourced: input.source !== undefined, documents: kept.sources.filter((one) => one.documentId !== null).length },
  })
  void keepMeaningOf(session.organizationId, row.id)
  if (row.status === 'unconfirmed') await onConfirmationAsked(row, session.userId)
  return { decision: await viewOf(desk, row.id) }
}

/** The decisions a change is about, as they stand, read before a person is asked to agree to it. */
export async function decisionsAsked(session: AuthorizedSession, projectId: string, at: readonly { decisionId: string; revision?: number }[]): Promise<DecisionView[]> {
  const desk = await deskOf(session, projectId, 'read')
  const rows = await inPool(at, READS_AT_ONCE, ({ decisionId, revision }) => currentAt(desk, decisionId, revision))
  return viewsOf(desk, rows, await loadOrganizationDirectory(desk.scope.organizationId))
}

/** Those of `decisionIds` this reader may read. */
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

async function change(
  desk: Desk,
  row: ProjectDecisionRow,
  act: DecisionAct,
  changes: DecisionChanges,
  replaces?: readonly Replaced[] | 'nothing-any-more'
): Promise<void> {
  const replaced = replaces && (replaces === 'nothing-any-more' ? replaces : { replaces, reader: desk.reader })
  const done = await changeDecision(row, act, actorOf(desk.session), changes, { replaced }).catch(refuseReplacement)
  if (!done) throw movedOn()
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
  { revision, topic, appliesTo, ...input }: CorrectDecisionRequest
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
    ...(topic !== undefined && { topic: await topicFor(desk, topic) }),
    ...(appliesTo !== undefined && { appliesTo: await partFor(desk, appliesTo) }),
  })
  if (row.status === 'unconfirmed' && row.askedUserId) await keepAskedOf(desk.scope, row.askedUserId)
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
    statement: input.statement,
    decidedOn: input.decidedOn ?? null,
    basis: input.basis ?? null,
    ...(input.reason !== undefined && { reason: input.reason }),
  })
  if (decided.status === 'unconfirmed') await onConfirmationAsked({ ...row, ...decided, statement: input.statement }, session.userId)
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
  if (row.status === 'confirmed') requirePersonDecision('Saying what a confirmed decision replaces')
  await change(desk, row, 'replaces_set', {}, await partsReplaced(desk, input.replaces, row.appliesTo))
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

/** A question whose answer was denied is still open; the denied answer stays in the history. */
async function deny(desk: Desk, row: StandingDecision): Promise<void> {
  const reopens = row.status === 'unconfirmed' && row.question !== null
  await change(
    desk,
    row,
    'denied',
    reopens
      ? { status: 'open', statement: row.question!, decidedByUserId: null, decidedByName: null, decidedOn: null, basis: null, askedUserId: null }
      : { status: 'not_decided' },
    reopens ? 'nothing-any-more' : undefined
  )
}

/** Null for an internal decision passed on to somebody else: whoever is no longer named in it does not read it. */
async function answerOne(desk: Desk, answer: DecisionAnswerRequest): Promise<DecisionView | null> {
  const { session, scope } = desk
  const row = await currentAt(desk, answer.decisionId, answer.revision)
  const waits = row.status === 'unconfirmed' || (row.status === 'open' && answer.answer === 'no')
  if (!waits) throw new ConflictError('Nothing is asked about this decision any more.', { reason: DECISION_REFUSAL.notWaiting })
  const may = mayOf(row, desk)
  if (!may.answer && !(answer.answer === 'no' && may.withdraw)) throw notYoursToAnswer()
  if (answer.answer === 'yes') {
    await change(desk, row, 'confirmed', {
      status: 'confirmed',
      confirmedBy: session.userId,
      confirmedAt: new Date(),
      ...(answer.statement !== undefined && { statement: answer.statement }),
      ...(answer.decidedOn !== undefined && { decidedOn: answer.decidedOn }),
      ...(answer.basis !== undefined && { basis: answer.basis }),
    })
    await onDecisionAnswered(row, 'confirmed', session.userId)
  } else if (answer.answer === 'no') {
    await deny(desk, row)
    await onDecisionAnswered(row, 'denied', session.userId)
  } else {
    const decided = await confirmingOf(session, scope.projectId, answer, { leads: desk.reader.leads, personSaysSo: true })
    await change(desk, row, decided.status === 'confirmed' ? 'confirmed' : 'passed_on', {
      ...decided,
      ...(answer.statement !== undefined && { statement: answer.statement }),
      ...(answer.decidedOn !== undefined && { decidedOn: answer.decidedOn }),
      basis: answer.basis ?? null,
    })
    if (decided.status === 'unconfirmed') await onConfirmationAsked({ ...row, ...decided }, session.userId)
    await onDecisionAnswered(row, decided.status === 'confirmed' ? 'confirmed' : 'passed_on', session.userId)
  }
  if (row.askedUserId) await keepAskedOf(scope, row.askedUserId)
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

/** Each answer stands on its own: one somebody else was faster with does not hold up the rest. */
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
