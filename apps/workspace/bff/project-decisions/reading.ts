import 'server-only'
import { nextOffsetCursor, offsetPageOf } from '@/lib/api/offset-page'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PERMISSION_CHECKS_AT_ONCE } from '@/lib/authz/project-membership'
import type { ProjectDecisionEventRow, ProjectDecisionSourceRow } from '@/lib/db/schema/project-decisions'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import { decisionPath } from './address'
import { holdingAlongside } from './alongside'
import { decisionAsFile } from './as-file'
import { confirmerOrLead } from './confirming'
import { deskOf, everybodysDesk, mayOf, nameOf, onDay, waitedFor, waitsForAnother, type Desk, type Directory } from './desk'
import { linkedDecisions, replacementsAround, type LinkedRow } from './linked-repository'
import { promisesIn } from './notices'
import { besideOf } from './pairs-repository'
import { findDecision, listDecisionEvents, listDecisionFolders, listDecisionRows, listHolding, type StandingDecision } from './repository'
import { peopleNamed, seenSources, sourceView, type SourceReader } from './sources'
import { listDecisionSources } from './sources-repository'
import type { DecisionDetail, DecisionList, DecisionView, LinkedDecision, ListDecisionsQuery } from './wire'

function linkTo(linked: ReadonlyMap<string, LinkedRow>, decisionId: string): LinkedDecision {
  const other = linked.get(decisionId)
  return other?.readable
    ? { decisionId, number: other.number, statement: other.statement, confirmed: other.confirmed, holds: other.holds }
    : { decisionId: null, number: null, statement: null, confirmed: other?.confirmed ?? false, holds: other?.holds ?? false }
}

const sourceReaderOf = ({ reader, writes }: Desk, directory: Directory): SourceReader => ({
  userId: reader.userId,
  leads: reader.leads,
  writes,
  nameOf: (userId) => nameOf(directory, userId),
})

const nobodyLeads = (error: unknown): null => {
  if (error instanceof UnprocessableError) return null
  throw error
}

export async function viewsOf(desk: Desk, rows: readonly StandingDecision[], directory: Directory, { alongside = true }: { alongside?: boolean } = {}): Promise<DecisionView[]> {
  const ids = rows.map((row) => row.id)
  const [{ links, now, linked }, sources, pairs] = await Promise.all([replacementsAround(desk.scope, ids, desk.reader), listDecisionSources(desk.scope, ids), besideOf(desk.scope, ids)])
  const besides = await linkedDecisions(desk.scope, [...new Set(pairs.map(({ besideId }) => besideId))], desk.reader)
  const heldBeside = (row: StandingDecision): LinkedDecision[] => {
    if (row.standing !== 'confirmed' && row.standing !== 'unconfirmed') return []
    const others = pairs.filter(({ decisionId, besideId }) => decisionId === row.id && !links.some((link) => link.decisionId === row.id && link.replacesId === besideId))
    return others.map(({ besideId }) => linkTo(besides, besideId)).filter(({ decisionId, holds }) => decisionId !== null && holds)
  }
  const waiting = rows.filter((row) => row.status === 'unconfirmed')
  const [seen, promises, holding] = await Promise.all([
    seenSources(desk.session, desk.scope, sources, desk.reader.userId),
    waiting.some((row) => waitsForAnother(row, desk)) ? promisesIn(desk.scope) : new Map<string, Date>(),
    alongside && waiting.length > 0 ? listHolding(desk.scope, desk.reader) : [],
  ])
  const beside = holdingAlongside(
    (alongside ? waiting : []).map((row) => ({ ...row, replaces: links.filter((link) => link.decisionId === row.id).map((link) => link.replacesId) })),
    holding
  )
  const mightSayOver = alongside ? rows.filter((row) => mayOf(row, desk).sayOver) : []
  const wouldAsk = new Map(
    await inPool([...new Set(mightSayOver.map((row) => row.confirmedBy))], PERMISSION_CHECKS_AT_ONCE, async (confirmedBy) => [confirmedBy, await confirmerOrLead(desk.session, desk.scope.projectId, confirmedBy).catch(nobodyLeads)] as const)
  )
  const today = onDay(new Date())
  const reminding = (row: StandingDecision): Pick<DecisionView, 'remindedAt' | 'promisedFor'> & { remind: boolean } => {
    if (!waitsForAnother(row, desk)) return { remindedAt: null, promisedFor: null, remind: false }
    const promise = promises.get(row.askedUserId ?? '')
    return { remindedAt: row.remindedAt?.toISOString() ?? null, promisedFor: promise?.toISOString() ?? null, remind: row.returnedAt !== null || (!promise && onDay(row.remindedAt) !== today) }
  }
  const reader = sourceReaderOf(desk, directory)
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    path: decisionPath(row),
    statement: row.statement,
    question: row.question,
    folder: row.folder,
    appliesTo: row.appliesTo,
    standing: row.standing,
    decidedByUserId: row.decidedByUserId,
    decidedByName: row.decidedByName ?? nameOf(directory, row.decidedByUserId),
    decidedOn: row.decidedOn,
    withoutProof: row.decidedByName !== null && !sources.some((source) => source.decisionId === row.id && source.documentName !== null),
    reason: row.reason,
    askedUserId: row.status === 'unconfirmed' ? row.askedUserId : null,
    askedName: row.status === 'unconfirmed' ? nameOf(directory, row.askedUserId) : null,
    confirmedByUserId: row.confirmedBy,
    confirmedByName: nameOf(directory, row.confirmedBy),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    internal: row.internal,
    replaces: links.filter((link) => link.decisionId === row.id).map((link) => linkTo(linked, link.replacesId)),
    replacedBy: links.filter((link) => link.replacesId === row.id).map((link) => linkTo(linked, link.decisionId)),
    nowHolds: now.filter((link) => link.replacesId === row.id).map((link) => linkTo(linked, link.decisionId)),
    beside: heldBeside(row),
    sources: sources.filter((source) => source.decisionId === row.id).map((source) => sourceView(source, seen.get(source.id)!, row, reader)),
    revision: row.revision,
    createdByName: nameOf(directory, row.writtenBy),
    byAgent: row.byAgent,
    createdAt: row.writtenAt.toISOString(),
    questionByName: row.question === null ? null : nameOf(directory, row.createdBy),
    questionAt: row.question === null ? null : row.createdAt.toISOString(),
    readByNames: row.internal ? [...new Set(peopleNamed(row).flatMap((userId) => nameOf(directory, userId) ?? []))] : null,
    alongside: (beside.get(row.id) ?? []).map(({ id, ...one }) => ({ decisionId: id, ...one })),
    remindedAt: reminding(row).remindedAt,
    returnedAt: row.returnedAt?.toISOString() ?? null,
    promisedFor: reminding(row).promisedFor,
    saidOver:
      row.standing === 'confirmed' && row.overSaidAt !== null
        ? { byName: nameOf(directory, row.overSaidBy), askedName: nameOf(directory, row.overAskedUserId), at: row.overSaidAt.toISOString(), note: row.overNote }
        : null,
    asksIfOver: mayOf(row, desk).sayOver ? nameOf(directory, wouldAsk.get(row.confirmedBy) ?? null) : null,
    may: { ...mayOf(row, desk), remind: reminding(row).remind },
    waitsForMe: desk.reader.userId !== null && waitedFor(row) === desk.reader.userId,
  }))
}

export async function viewIfReadable(desk: Desk, decisionId: string): Promise<DecisionView | null> {
  const row = await findDecision(desk.scope, decisionId, desk.reader)
  if (!row) return null
  const [view] = await viewsOf(desk, [row], await loadOrganizationDirectory(desk.scope.organizationId))
  return view
}

export async function viewOf(desk: Desk, decisionId: string): Promise<DecisionView> {
  const view = await viewIfReadable(desk, decisionId)
  if (!view) throw new NotFoundError()
  return view
}

export async function listDecisions(session: AuthorizedSession, projectId: string, query: ListDecisionsQuery): Promise<DecisionList> {
  const own = await deskOf(session, projectId, 'read')
  const desk = query.forEverybody ? everybodysDesk(own) : own
  const page = offsetPageOf(query)
  if (query.nearTo) {
    const near = holdingAlongside([{ id: '', statement: query.nearTo, folder: query.folder ?? null, replaces: [] }], await listHolding(desk.scope, desk.reader)).get('') ?? []
    const [found, folders, directory] = await Promise.all([
      Promise.all(near.map(({ id }) => findDecision(desk.scope, id, desk.reader))),
      listDecisionFolders(desk.scope, desk.reader),
      loadOrganizationDirectory(session.organizationId),
    ])
    return { decisions: await viewsOf(desk, found.filter((row) => row !== null), directory), nextCursor: null, folders, mayRecord: desk.writes, leads: desk.reader.leads }
  }
  const filter = { standing: query.standing, folder: query.folder, words: query.query, waitingFor: query.waitingForMe ? session.userId : undefined }
  const [rows, folders, directory] = await Promise.all([
    listDecisionRows(desk.scope, desk.reader, filter, page),
    listDecisionFolders(desk.scope, desk.reader),
    loadOrganizationDirectory(session.organizationId),
  ])
  const decisions = await viewsOf(desk, rows.slice(0, page.limit), directory, { alongside: !query.asFiles })
  return {
    decisions: query.asFiles ? decisions.map((decision) => ({ ...decision, file: decisionAsFile(decision) })) : decisions,
    nextCursor: nextOffsetCursor(page, rows.length),
    folders,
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
  const { fields = {}, replaces = [], beside = [], note = null } = event.before ?? {}
  const named = (at: (row: ProjectDecisionSourceRow) => number | null) =>
    event.act === 'attachments_set' ? sources.filter(({ row }) => row.documentName !== null && at(row) === event.revision).map(({ name }) => name) : []
  return {
    act: event.act,
    byName: nameOf(directory, event.actorUserId),
    byAgent: event.decisionSource === 'agent',
    source: event.decisionSource,
    at: event.createdAt.toISOString(),
    before: Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, /(UserId|confirmedBy)$/.test(field) ? nameOf(directory, value) : value])),
    replacedBefore: replaces.map((id) => linkTo(linked, id)),
    besideBefore: beside.map((id) => linkTo(linked, id)).filter(({ decisionId }) => decisionId !== null),
    note,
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
  const linkedOnce = [...new Set(events.flatMap((event) => [...(event.before?.replaces ?? []), ...(event.before?.beside ?? [])]))]
  const [[decision], seen, linked] = await Promise.all([
    viewsOf(desk, [row], directory),
    seenSources(session, desk.scope, everAttached),
    linkedDecisions(desk.scope, linkedOnce, desk.reader),
  ])
  const reader = sourceReaderOf(desk, directory)
  const sources = everAttached.map((source) => ({ row: source, name: sourceView(source, seen.get(source.id)!, row, reader).documentName }))
  return { decision, history: events.map((event) => eventView(event, linked, directory, sources)) }
}
