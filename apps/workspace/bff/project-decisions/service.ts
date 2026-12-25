import 'server-only'
import { actingProposalId } from '@/lib/agent-api/acting-session'
import { callDecisionSource, requirePersonDecision } from '@/lib/agent-api/person-decision'
import { captureServer } from '@/lib/analytics/posthog-server'
import { nextOffsetCursor, offsetPageOf } from '@/lib/api/offset-page'
import { ConflictError, ForbiddenError, isApiError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, getRestrictedFolderIds, readableFolderIdsFor } from '@/lib/authz/folder-access'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentTitle } from '@/lib/documents/display-name'
import { resolveTopic } from '@/lib/memory-topics/topic'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { confirmingOf } from './confirming'
import { onConfirmationAsked, onDecisionAnswered, settleAskedOf } from './notices'
import {
  changeDecision,
  findDecision,
  insertDecision,
  listDecisionEvents,
  listDecisionRows,
  listDecisionSources,
  listDecisionTopics,
  listWithheldDecisions,
  NothingToReplaceError,
  ReplacementCircleError,
  replacementsAround,
  TooManyDecisionsError,
  DecisionIdTakenError,
  type DecisionActor,
  type DecisionChanges,
  type DecisionReader,
  type DecisionScope,
  type NewDecisionSource,
  type Replaced,
  type StandingDecision,
} from './repository'
import { DECISION_REFUSAL, MAX_DECISIONS_PER_PROJECT, type DecisionAct } from './vocabulary'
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
  SetReplacedRequest,
} from './wire'

type Directory = ReadonlyMap<string, DirectoryPerson>

interface Desk {
  readonly session: AuthorizedSession
  readonly scope: DecisionScope
  readonly reader: DecisionReader
  readonly closed: boolean
  readonly writes: boolean
}

const nameOf = (directory: Directory, userId: string | null): string | null => (userId ? (directory.get(userId)?.name ?? null) : null)

async function deskOf(session: AuthorizedSession, projectId: string, need: 'read' | 'write' | 'answer'): Promise<Desk> {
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

const actorOf = (session: AuthorizedSession): DecisionActor => ({ userId: session.userId, byAgent: byAgent() })
/** A card the agent worded and a person pressed is still the agent's sentence, though the person's word. */
const wordedByAgent = (): boolean => byAgent() || actingProposalId() !== undefined

const movedOn = () => new ConflictError('Somebody changed this decision a moment ago. Read it again.', { reason: DECISION_REFUSAL.moved })

function mayOf(row: StandingDecision, { reader, closed, writes }: Desk): DecisionView['may'] {
  const { userId, leads } = reader
  const waits = !closed && row.status === 'unconfirmed' && (row.askedUserId === userId || leads)
  const droppable = row.status === 'open' && (row.createdBy === userId || leads)
  const corrects: readonly (string | null)[] = { open: [row.createdBy], unconfirmed: [row.createdBy, row.askedUserId], confirmed: [row.confirmedBy], not_decided: [] }[row.status]
  const correct = writes && corrects.includes(userId)
  return {
    answer: waits || (writes && droppable),
    correct,
    sort: writes && row.status !== 'not_decided',
    decide: writes && row.status === 'open',
    replace: (correct || (writes && leads)) && (row.status === 'unconfirmed' || row.status === 'confirmed'),
  }
}

async function viewsOf(desk: Desk, rows: readonly StandingDecision[], directory: Directory): Promise<DecisionView[]> {
  const { links, linked } = await replacementsAround(desk.scope, rows.map((row) => row.id), desk.reader)
  const linkTo = (decisionId: string, onlyFor: string | null): LinkedDecision => {
    const other = linked.get(decisionId)
    return other?.readable
      ? { decisionId, number: other.number, statement: other.statement, onlyFor, confirmed: other.confirmed }
      : { decisionId: null, number: null, statement: null, onlyFor: null, confirmed: other?.confirmed ?? false }
  }
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    statement: row.statement,
    question: row.question,
    topic: row.topic,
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
    replaces: links.filter((link) => link.decisionId === row.id).map((link) => linkTo(link.replacesId, link.onlyFor)),
    replacedBy: links.filter((link) => link.replacesId === row.id).map((link) => linkTo(link.decisionId, link.onlyFor)),
    revision: row.revision,
    createdByName: nameOf(directory, row.createdBy),
    byAgent: row.byAgent,
    createdAt: row.createdAt.toISOString(),
    may: mayOf(row, desk),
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
  const filter = { standing: query.standing, topic: query.topic, askedUserId: query.waitingForMe ? session.userId : undefined }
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

export async function readDecision(session: AuthorizedSession, projectId: string, decisionId: string): Promise<DecisionDetail> {
  const desk = await deskOf(session, projectId, 'read')
  const decision = await viewOf(desk, decisionId)
  const [sources, events, directory] = await Promise.all([
    listDecisionSources(session.organizationId, decisionId),
    listDecisionEvents(session.organizationId, decisionId),
    loadOrganizationDirectory(session.organizationId),
  ])
  const opened = await Promise.all(sources.map((source) => source.documentId !== null && mayOpen(session, source.documentId)))
  return {
    decision,
    sources: sources.map((source, index) => {
      const folderCloses = source.restrictedFolderId !== null && !desk.reader.readableFolderIds.includes(source.restrictedFolderId)
      const closed = source.documentId === null ? folderCloses : !opened[index]
      return {
        label: source.label,
        quote: closed ? null : source.quote,
        documentName: closed ? null : source.documentName,
        documentId: opened[index] ? source.documentId : null,
      }
    }),
    history: events.map((event) => ({
      act: event.act,
      byName: nameOf(directory, event.actorUserId),
      byAgent: event.byAgent,
      at: event.createdAt.toISOString(),
      before: Object.fromEntries(
        Object.entries(event.before ?? {}).map(([field, value]) => [field, /(UserId|confirmedBy)$/.test(field) ? nameOf(directory, value) : value])
      ),
    })),
  }
}

const mayOpen = (session: AuthorizedSession, documentId: string): Promise<boolean> =>
  getAccessibleDocument(session, documentId).then(
    () => true,
    (error: unknown) => {
      if (isApiError(error)) return false
      throw error
    }
  )

async function sourceOf({ session, scope }: Desk, source: NonNullable<RecordDecisionRequest['source']>): Promise<NewDecisionSource> {
  const words = { label: source.label ?? null, quote: source.quote ?? null }
  if (!source.documentId) return { ...words, documentId: null, documentName: null, restrictedFolderId: null }
  const document = await getAccessibleDocument(session, source.documentId)
  if (document.projectId !== scope.projectId) throw new NotFoundError('No document of this project has that id.')
  const restricted = document.folderId !== null && (await getRestrictedFolderIds(scope.organizationId, scope.projectId)).includes(document.folderId)
  return {
    ...words,
    documentId: document.id,
    documentName: documentTitle(document),
    restrictedFolderId: restricted ? document.folderId : null,
  }
}

const topicFor = async ({ scope, reader }: Desk, topic: string | null | undefined): Promise<string | null> =>
  topic ? resolveTopic(topic, await listDecisionTopics(scope, reader)) : null

const replacedOf = (replaces: SetReplacedRequest['replaces']): Replaced[] =>
  replaces.map(({ decisionId, onlyFor }) => ({ decisionId, onlyFor: onlyFor ?? null }))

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
  const kept = input.source ? await sourceOf(desk, input.source) : null
  if (kept?.restrictedFolderId && input.internal === undefined) {
    throw new UnprocessableError('Its document lies in a restricted folder. Say whether the project may read the decision: `internal` true or false.', {
      field: 'internal',
      reason: DECISION_REFUSAL.sayWhoReads,
    })
  }
  const internal = input.internal ?? false
  const personSaysSo = !byAgent() && input.source?.quote === undefined
  const decided = input.open
    ? { status: 'open' as const, decidedByUserId: null, decidedByName: null, askedUserId: null, confirmedBy: null, confirmedAt: null }
    : await confirmingOf(session, projectId, input, { leads: desk.reader.leads, personSaysSo })
  const { row, repeated } = await insertDecision(
    {
      id: input.newDecisionId?.toLowerCase(),
      ...desk.scope,
      ...decided,
      statement: input.statement,
      question: input.open ? input.statement : null,
      teamStatement: input.teamStatement ?? null,
      topic: await topicFor(desk, input.topic),
      decidedOn: input.open ? null : (input.decidedOn ?? null),
      basis: input.open ? null : (input.basis ?? null),
      reason: input.reason ?? null,
      internal,
      restrictedFolderIds: internal && kept?.restrictedFolderId ? [kept.restrictedFolderId] : null,
      createdBy: session.userId,
      byAgent: wordedByAgent(),
    },
    { source: kept, replaces: replacedOf(input.replaces ?? []), reader: desk.reader, actor: actorOf(session) }
  ).catch(refuseReplacement)
  if (repeated) return { decision: await viewOf(desk, row.id) }
  captureServer({
    event: 'project_decision_recorded',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { project_id: projectId, status: row.status, internal, by_agent: row.byAgent, replaces: (input.replaces ?? []).length > 0, sourced: kept !== null },
  })
  if (row.status === 'unconfirmed') await onConfirmationAsked(row, session.userId)
  return { decision: await viewOf(desk, row.id) }
}

async function currentAt(desk: Desk, decisionId: string, revision: number): Promise<StandingDecision> {
  const row = await findDecision(desk.scope, decisionId, desk.reader)
  if (!row) throw new NotFoundError('No decision of this project has that id.')
  if (row.revision !== revision) throw movedOn()
  return row
}

async function change(
  desk: Desk,
  row: ProjectDecisionRow,
  act: DecisionAct,
  changes: DecisionChanges,
  replaces?: readonly Replaced[]
): Promise<void> {
  const done = await changeDecision(row, act, actorOf(desk.session), changes, replaces && { replaces, reader: desk.reader }).catch(refuseReplacement)
  if (!done) throw movedOn()
}

const notYoursToCorrect = () =>
  new ForbiddenError('A confirmed decision is corrected by the person who confirmed it, any other by its author or the person asked. If something else was decided, record a new decision that replaces it.', {
    reason: DECISION_REFUSAL.notCorrectable,
  })

export async function correctDecision(
  session: AuthorizedSession,
  projectId: string,
  decisionId: string,
  { revision, topic, ...input }: CorrectDecisionRequest
): Promise<{ decision: DecisionView }> {
  const desk = await deskOf(session, projectId, 'write')
  const row = await currentAt(desk, decisionId, revision)
  const may = mayOf(row, desk)
  const corrects = Object.values(input).some((value) => value !== undefined)
  if (corrects ? !may.correct : !may.sort) throw notYoursToCorrect()
  await change(desk, row, 'corrected', {
    ...input,
    ...(row.status === 'open' && input.statement !== undefined && { question: input.statement }),
    ...(topic !== undefined && { topic: await topicFor(desk, topic) }),
  })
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
  await change(desk, row, 'replaces_set', {}, replacedOf(input.replaces))
  return { decision: await viewOf(desk, decisionId) }
}

const notYoursToAnswer = () => new ForbiddenError('Another person is asked about this.', { reason: DECISION_REFUSAL.notYours })

/** Null for an internal decision passed on to somebody else: whoever is no longer named in it does not read it. */
async function answerOne(desk: Desk, answer: DecisionAnswerRequest): Promise<DecisionView | null> {
  const { session, scope } = desk
  const row = await currentAt(desk, answer.decisionId, answer.revision)
  const waits = row.status === 'unconfirmed' || (row.status === 'open' && answer.answer === 'no')
  if (!waits) throw new ConflictError('Nothing is asked about this decision any more.', { reason: DECISION_REFUSAL.notWaiting })
  if (!mayOf(row, desk).answer) throw notYoursToAnswer()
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
    await change(desk, row, 'denied', { status: 'not_decided' })
    await onDecisionAnswered(row, 'denied', session.userId)
  } else {
    const decided = await confirmingOf(session, scope.projectId, answer, { leads: desk.reader.leads, personSaysSo: true })
    await change(desk, row, decided.status === 'confirmed' ? 'confirmed' : 'passed_on', {
      ...decided,
      ...(answer.statement !== undefined && { statement: answer.statement }),
      ...(answer.decidedOn !== undefined && { decidedOn: answer.decidedOn }),
      ...(answer.basis !== undefined && { basis: answer.basis }),
    })
    if (decided.status === 'unconfirmed') await onConfirmationAsked({ ...row, ...decided }, session.userId)
    await onDecisionAnswered(row, decided.status === 'confirmed' ? 'confirmed' : 'passed_on', session.userId)
  }
  if (row.askedUserId) await settleAskedOf(scope, row.askedUserId)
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
