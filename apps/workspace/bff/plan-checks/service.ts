import 'server-only'
import { ApiError, ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { requireProjectAccess } from '@/lib/authz/projects'
import { currentActingSession } from '@/lib/agent-api/acting-session'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { directoryNames } from '@/lib/annotations/annotation-views'
import { notRaisedView } from '@/lib/annotations/set-aside-view'
import { markRegion } from '@/lib/annotations/types'
import { findConversationInOrg } from '@/lib/conversations/repository'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentDisplayName } from '@/lib/documents/display-name'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { personLocale } from '@/lib/user-preferences/person-locale'
import type { PlanCheckRow } from '@/lib/db/schema/plan-checks'
import type { TurnOutcomeRequest } from '@/lib/turns/outcome-types'
import {
  closeOpenPoints,
  findPlanCheck,
  findPlanCheckById,
  findProjectAnnotations,
  insertFindings,
  insertPlanCheck,
  listCheckDocuments,
  listCheckFindings,
  listCheckNotRaised,
  listCheckPoints,
  listPlanChecks,
  moveCheck,
  recordPointOutcomes,
  updatePlannedCheck,
  type CheckDocumentRow,
  type DocumentReadScope,
  type PlanPatch,
} from './repository'
import { handOffRun, type HandOff } from './hand-off'
import {
  FINDING_GROUPS,
  NOT_REACHED_REASONS,
  runConversationTitle,
  runRequestText,
  PLAN_CHECK_FOCUS,
  PLAN_CHECK_LIFECYCLE,
  estimateEffort,
  findingGroupOf,
  type CheckDocumentInput,
  type CreatePlanCheck,
  type FindingGroup,
  type PlanCheckListQuery,
  type PlanCheckListResponse,
  type PlanCheckSummaryView,
  type PlanCheckView,
  type UpdatePlanCheck,
} from './wire'

export const PLAN_CHECK_REASONS = {
  notPlanned: 'plan-check-not-planned',
  notRunning: 'plan-check-not-running',
  noPoints: 'plan-check-no-points',
  noVersion: 'plan-check-no-version',
  wrongProject: 'plan-check-document-elsewhere',
  startFailed: 'plan-check-start-failed',
  budget: 'plan-check-budget',
} as const

const READ = 'project:view'

interface PlanCheckCursor {
  createdAt: string
  id: string
}

const encodePlanCheckCursor = (cursor: PlanCheckCursor): string =>
  Buffer.from(`${cursor.createdAt}|${cursor.id}`, 'utf8').toString('base64url')

function decodePlanCheckCursor(text: string): PlanCheckCursor | null {
  const [createdAt, id] = Buffer.from(text, 'base64url').toString('utf8').split('|')
  if (!createdAt || !id || Number.isNaN(Date.parse(createdAt)) || !/^[0-9a-f-]{36}$/i.test(id)) return null
  return { createdAt, id }
}

async function readScope(session: AuthorizedSession, projectId: string): Promise<DocumentReadScope> {
  const [reader, hiddenFolderIds] = await Promise.all([
    shelfReaderFor(session, { scope: 'project', projectId }),
    getHiddenFolderIds(session, projectId),
  ])
  return { reader, hiddenFolderIds }
}

async function requireCheck(session: AuthorizedSession, projectId: string, checkId: string): Promise<PlanCheckRow> {
  const check = await findPlanCheck(session.organizationId, projectId, checkId)
  if (!check) throw new NotFoundError('No plan check with that id in this project.')
  return check
}

async function resolveDocuments(
  session: AuthorizedSession,
  projectId: string,
  inputs: readonly CheckDocumentInput[]
): Promise<CheckDocumentRow[]> {
  const seen = new Set<string>()
  const rows: CheckDocumentRow[] = []
  for (const input of inputs) {
    if (seen.has(input.documentId)) continue
    seen.add(input.documentId)
    const document = await getAccessibleDocument(session, input.documentId, 'read')
    if (document.scope !== 'project' || document.projectId !== projectId) {
      throw new UnprocessableError('Every file of a plan check must be a document of its project.', {
        reason: PLAN_CHECK_REASONS.wrongProject,
        documentId: input.documentId,
      })
    }
    const versionId = input.versionId ?? document.publishedVersionId
    if (!versionId) {
      throw new UnprocessableError('That document has no revision to compare yet.', {
        reason: PLAN_CHECK_REASONS.noVersion,
        documentId: input.documentId,
      })
    }
    rows.push({
      documentId: document.id,
      versionId,
      role: input.role ?? 'subject',
      pages: input.pages ? [...new Set(input.pages)].sort((a, b) => a - b) : null,
      note: input.note ?? null,
    })
  }
  return rows
}

const normalFocus = (focus: readonly string[] | null | undefined) =>
  focus && focus.length > 0 ? PLAN_CHECK_FOCUS.filter((key) => focus.includes(key)) : null

const iso = (value: Date | string | null) => (value === null ? null : new Date(value).toISOString())

function rethrowForeignKey(error: unknown): never {
  const code = (error as { code?: unknown; cause?: { code?: unknown } })?.code ?? (error as { cause?: { code?: unknown } })?.cause?.code
  if (code === '23503') {
    throw new UnprocessableError('A revision does not belong to its document, or a file is not of this project.', {
      reason: PLAN_CHECK_REASONS.noVersion,
    })
  }
  throw error
}

async function ownConversation(session: AuthorizedSession, projectId: string, conversationId: string | undefined) {
  if (!conversationId) return null
  const conversation = await findConversationInOrg(conversationId, session.organizationId)
  const own =
    conversation !== null &&
    !conversation.deletedAt &&
    conversation.projectId === projectId &&
    conversation.createdBy === session.userId
  return own ? conversation.id : null
}

export async function createPlanCheck(
  session: AuthorizedSession,
  projectId: string,
  input: CreatePlanCheck
): Promise<PlanCheckView> {
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  const documents = await resolveDocuments(session, projectId, input.documents)
  const conversationId = await ownConversation(session, projectId, input.conversationId)
  const byAgent = currentActingSession() !== undefined
  const row = await insertPlanCheck({
    organizationId: session.organizationId,
    projectId,
    title: input.title,
    purpose: input.purpose ?? null,
    focus: normalFocus(input.focus),
    startedBy: session.userId,
    startedByKind: byAgent ? 'agent' : 'person',
    conversationId,
    documents,
    points: input.points,
  }).catch(rethrowForeignKey)
  return viewOf(session, row)
}

function coverageOf(points: { outcome: string }[]) {
  return {
    checked: points.filter((point) => point.outcome === 'checked').length,
    notChecked: points.filter((point) => point.outcome === 'not_checked').length,
    undecidable: points.filter((point) => point.outcome === 'undecidable').length,
    open: points.filter((point) => point.outcome === 'planned').length,
  }
}

async function viewOf(session: AuthorizedSession, check: PlanCheckRow): Promise<PlanCheckView> {
  const scope = await readScope(session, check.projectId)
  const [documents, points, findings, notRaised, names] = await Promise.all([
    listCheckDocuments(session.organizationId, check.id, scope),
    listCheckPoints(session.organizationId, check.id),
    listCheckFindings(session.organizationId, check.id, scope),
    listCheckNotRaised(session.organizationId, check.id, scope),
    directoryNames(session.organizationId),
  ])
  const byGroup = Object.fromEntries(FINDING_GROUPS.map((group) => [group, 0])) as Record<FindingGroup, number>
  const findingList = findings.map(({ finding: state, setAsideReason, setAsideNote, x, y, w, h, points: drawn, ...finding }) => {
    const group = findingGroupOf(finding.kind, state)
    if (!setAsideReason) byGroup[group] += 1
    return {
      ...finding,
      region: markRegion({ page: finding.page, x, y, w, h, points: drawn }),
      group,
      setAside: setAsideReason ? { reason: setAsideReason, note: setAsideNote } : null,
    }
  })
  const pageCount = documents.every((document) => document.pages)
    ? documents.reduce((sum, document) => sum + (document.pages?.length ?? 0), 0)
    : null
  const coverage = coverageOf(points)
  return {
    id: check.id,
    projectId: check.projectId,
    title: check.title,
    purpose: check.purpose,
    focus: check.focus ?? [],
    status: check.status,
    startedBy: check.startedBy,
    startedByName: names.get(check.startedBy)?.name ?? null,
    startedByKind: check.startedByKind,
    confirmedBy: check.confirmedBy,
    conversationId: check.conversationId,
    createdAt: new Date(check.createdAt).toISOString(),
    startedAt: iso(check.startedAt),
    finishedAt: iso(check.finishedAt),
    summary: check.summary,
    progress: { done: points.length - coverage.open, total: points.length },
    findings: findings.length,
    documents: documents.map((document) => ({
      documentId: document.documentId,
      name: documentDisplayName(document),
      versionId: document.versionId,
      versionNumber: document.versionNumber,
      isCurrentVersion: document.versionId === document.publishedVersionId,
      role: document.role,
      pages: document.pages,
      note: document.note,
    })),
    points,
    findingList,
    counts: {
      byGroup,
      proposed: findings.filter((finding) => finding.status === 'proposed').length,
      taken: findings.filter((finding) => finding.status === 'open' || finding.status === 'resolved').length,
      discarded: findings.filter((finding) => finding.status === 'dismissed' && !finding.setAsideReason).length,
      setAside: findings.filter((finding) => finding.setAsideReason).length,
    },
    notRaised: notRaised.map((row) =>
      notRaisedView(
        { ...row, id: row.annotationId, setAsideReason: row.reason, setAsideNote: row.note },
        names.get(row.closedBy ?? '')?.name ?? null
      )
    ),
    coverage,
    effort: { pages: pageCount, minutes: estimateEffort(pageCount, documents.length, points.length) },
    canEdit: check.status === 'planned',
    canStart: check.status === 'planned' && points.length > 0 && documents.length > 0,
  }
}

export async function getPlanCheck(session: AuthorizedSession, projectId: string, checkId: string): Promise<PlanCheckView> {
  await requireProjectAccess(session, projectId, READ)
  return viewOf(session, await requireCheck(session, projectId, checkId))
}

export async function listProjectPlanChecks(
  session: AuthorizedSession,
  projectId: string,
  query: PlanCheckListQuery
): Promise<PlanCheckListResponse> {
  await requireProjectAccess(session, projectId, READ)
  const before = query.cursor ? decodePlanCheckCursor(query.cursor) : null
  if (query.cursor && !before) throw new UnprocessableError('That cursor is not one plan-check-list returned.')
  const rows = await listPlanChecks(session.organizationId, projectId, { ...query, limit: query.limit + 1, before })
  const page = rows.slice(0, query.limit)
  const last = page.at(-1)
  const nextCursor =
    rows.length > query.limit && last
      ? encodePlanCheckCursor({ createdAt: new Date(last.check.createdAt).toISOString(), id: last.check.id })
      : null
  const checks: PlanCheckSummaryView[] = page.map(({ check, pointsDone, pointsTotal, findings }) => ({
    id: check.id,
    projectId: check.projectId,
    title: check.title,
    status: check.status,
    startedByKind: check.startedByKind,
    createdAt: new Date(check.createdAt).toISOString(),
    startedAt: iso(check.startedAt),
    finishedAt: iso(check.finishedAt),
    progress: { done: pointsDone, total: pointsTotal },
    findings,
  }))
  return { checks, nextCursor }
}

const notPlanned = () =>
  new ConflictError('The plan check has started or ended; only a planned check can change.', {
    reason: PLAN_CHECK_REASONS.notPlanned,
  })

export async function updatePlanCheck(
  session: AuthorizedSession,
  projectId: string,
  checkId: string,
  patch: UpdatePlanCheck
): Promise<PlanCheckView> {
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  const check = await requireCheck(session, projectId, checkId)
  if (check.status !== 'planned') throw notPlanned()
  const write: PlanPatch = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.purpose !== undefined ? { purpose: patch.purpose ?? null } : {}),
    ...(patch.focus !== undefined ? { focus: normalFocus(patch.focus) } : {}),
    ...(patch.points !== undefined ? { points: patch.points } : {}),
    ...(patch.documents ? { documents: await resolveDocuments(session, projectId, patch.documents) } : {}),
  }
  const row = await updatePlannedCheck(session.organizationId, projectId, checkId, write).catch(rethrowForeignKey)
  if (!row) throw notPlanned()
  return viewOf(session, row)
}

export async function startPlanCheck(
  session: AuthorizedSession,
  projectId: string,
  checkId: string,
  handOff: HandOff = handOffRun
): Promise<PlanCheckView> {
  requirePersonDecision('Starting a plan check')
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  const check = await requireCheck(session, projectId, checkId)
  if (check.status !== 'planned') throw notPlanned()
  const [points, documents] = await Promise.all([
    listCheckPoints(session.organizationId, checkId),
    listCheckDocuments(session.organizationId, checkId, await readScope(session, projectId)),
  ])
  if (points.length === 0 || documents.length === 0) {
    throw new UnprocessableError('A plan check needs a file and at least one check point before it starts.', {
      reason: PLAN_CHECK_REASONS.noPoints,
    })
  }
  const outcome = await handOff({
    session,
    check,
    claim: (conversationId) =>
      moveCheck(session.organizationId, checkId, PLAN_CHECK_LIFECYCLE.sourcesOf('start'), {
        to: 'running',
        confirmedBy: session.userId,
        conversationId,
      }),
    release: () => moveCheck(session.organizationId, checkId, ['running'], { to: 'planned' }),
    message: runRequestText(check.title, await personLocale(session)),
    conversationTitle: runConversationTitle(check.title),
  })
  if (outcome.kind === 'taken') throw notPlanned()
  if (outcome.kind === 'failed') {
    throw new ApiError(outcome.budget ? 429 : 503, outcome.budget ? 'BUDGET_EXHAUSTED' : 'SERVICE_UNAVAILABLE', outcome.reason, {
      reason: outcome.budget ? PLAN_CHECK_REASONS.budget : PLAN_CHECK_REASONS.startFailed,
    })
  }
  return viewOf(session, outcome.check)
}

const notRunning = () =>
  new ConflictError('The plan check is not running: record outcomes and findings only while it runs.', {
    reason: PLAN_CHECK_REASONS.notRunning,
  })

export async function recordPlanCheckPoints(
  session: AuthorizedSession,
  projectId: string,
  checkId: string,
  input: { points: { pointId: string; outcome: 'checked' | 'not_checked' | 'undecidable'; reason?: string | null }[]; add?: string[] }
): Promise<PlanCheckView> {
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  await requireCheck(session, projectId, checkId)
  const result = await recordPointOutcomes(
    session.organizationId,
    checkId,
    input.points.map((point) => ({ pointId: point.pointId, outcome: point.outcome, reason: point.reason ?? null })),
    input.add ?? []
  )
  if (!result.running) throw notRunning()
  if (result.unknown.length > 0) {
    throw new UnprocessableError(`No check point ${result.unknown.join(', ')} in this plan check; read the ids with plan-check-get.`)
  }
  return getPlanCheck(session, projectId, checkId)
}

export async function linkPlanCheckFindings(
  session: AuthorizedSession,
  projectId: string,
  checkId: string,
  annotationIds: readonly string[]
): Promise<PlanCheckView & { linked: string[]; refused: { annotationId: string; reason: string }[] }> {
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  const check = await requireCheck(session, projectId, checkId)
  if (check.status !== 'running') throw notRunning()
  const unique = [...new Set(annotationIds)]
  const places = await findProjectAnnotations(session.organizationId, projectId, unique, await readScope(session, projectId))
  const found = new Set(places.map((place) => place.id))
  const { linked, elsewhere } = await insertFindings(
    session.organizationId,
    checkId,
    unique.filter((id) => found.has(id))
  )
  const refused = [
    ...unique.filter((id) => !found.has(id)).map((annotationId) => ({ annotationId, reason: 'not an annotation on a file of this project' })),
    ...elsewhere.map((annotationId) => ({ annotationId, reason: 'already a finding of another plan check' })),
  ]
  return { ...(await viewOf(session, check)), linked, refused }
}

export async function finishPlanCheck(
  session: AuthorizedSession,
  projectId: string,
  checkId: string,
  summary: string
): Promise<PlanCheckView> {
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  const check = await requireCheck(session, projectId, checkId)
  if (check.status !== 'running') throw notRunning()
  await closeOpenPoints(session.organizationId, checkId, NOT_REACHED_REASONS.ended)
  const row = await moveCheck(session.organizationId, checkId, PLAN_CHECK_LIFECYCLE.sourcesOf('finish'), { to: 'done', summary })
  if (!row) throw notRunning()
  return viewOf(session, row)
}

export async function cancelPlanCheck(
  session: AuthorizedSession,
  projectId: string,
  checkId: string,
  reason: string | null
): Promise<PlanCheckView> {
  await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  await requireCheck(session, projectId, checkId)
  const row = await moveCheck(session.organizationId, checkId, PLAN_CHECK_LIFECYCLE.sourcesOf('cancel'), {
    to: 'cancelled',
    summary: reason,
  })
  if (!row) {
    throw new ConflictError('The plan check has already ended.', { reason: PLAN_CHECK_REASONS.notRunning })
  }
  return viewOf(session, row)
}

export async function recordPlanCheckOutcome(request: TurnOutcomeRequest): Promise<boolean> {
  const check = await withPlatformAccess(
    'turn outcome: the chat socket names a turn by id, before any organization is known',
    () => findPlanCheckById(request.turnId)
  )
  if (!check || check.status !== 'running' || check.conversationId !== request.conversationId) return false
  const reason = request.outcome === 'stopped' ? NOT_REACHED_REASONS.stopped : NOT_REACHED_REASONS.ended
  await closeOpenPoints(check.organizationId, check.id, reason)
  const ended = await moveCheck(check.organizationId, check.id, ['running'], { to: 'done', summary: null })
  return ended !== null
}
