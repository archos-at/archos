import 'server-only'
import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import type { RevisionChangeRow } from '@/lib/db/schema/revision-changes'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { getAccessibleDocument } from '@/lib/documents/access'
import { AWAITING_DECLARATION, IN_FLIGHT_DOCUMENT_STATUSES } from '@/lib/documents/document-status'
import { findOpenJobId } from '@/lib/jobs-queue/repository'
import { storedFilingChoice } from '@/lib/documents/filing-choice'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { BFF_JOB_PRIORITY } from '@/lib/jobs-queue/types'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { planRevisionChanges, queueRevisionChanges, type RevisionChangesRequest } from './changes-queue'
import {
  alignByPointsRequestSchema,
  comparisonReasonSchema,
  WORTH_ANOTHER_RUN,
  type AlignByPointsResponse,
  type AnswerView,
  type ChangeView,
  type CompareAgainResponse,
  type ComparisonStatus,
  type ComparisonView,
  type RevisionChangesResponse,
  type RevisionFactsView,
} from './changes-wire'
import { listComparisons, MAX_COMPARISONS_READ, pickComparisonPoints, releasePickedPages } from './comparisons-repository'
import { currentComparisons } from './current-comparisons'
import { listChanges } from './revision-changes-repository'
import { listBulkNotes } from './repository'
import { bulkNoteView } from './service'

export function comparisonView(row: RevisionComparisonRow): ComparisonView {
  return {
    id: row.id,
    page: row.page,
    state: row.state,
    reasons: row.reasons.flatMap((reason) => {
      const parsed = comparisonReasonSchema.safeParse(reason)
      return parsed.success ? [parsed.data] : []
    }),
    alignedBy: row.alignedBy,
    pickedBy: row.pointsBy,
    matrix: row.matrix && row.matrix.length === 6 ? row.matrix : null,
    anchors: row.anchors,
    grid: row.grid,
    maxDeviationMm: row.maxDeviationMm,
    detectsFromMm: row.detectsFromMm,
    scale: row.scale,
    titleBlockExcluded: row.titleBlockExcluded,
    notCompared: row.notCompared,
    differences: row.differences,
    leftOut: row.leftOut,
    comparedAt: row.comparedAt?.toISOString() ?? null,
    olderDocumentId: row.olderDocumentId,
    olderVersionId: row.olderVersionId,
    olderPage: row.olderPage,
    declared: row.declared,
  }
}

export function changeView(row: RevisionChangeRow, comparison: RevisionComparisonRow): ChangeView {
  return {
    id: row.id,
    comparisonId: row.comparisonId,
    page: comparison.page,
    olderPage: comparison.olderPage,
    foundAt: row.foundAt,
    kind: row.kind,
    guard: row.guard,
    area: row.area,
    words: row.words,
    wordsBy: row.wordsBy,
    newerBox: row.newerBox,
    olderBox: row.olderBox,
    figures: row.figures,
    shiftMm: row.move?.shift_mm ?? null,
    inkBefore: row.inkBefore,
    annotationId: row.annotationId,
  }
}

export async function changesOf(organizationId: string, rows: readonly RevisionComparisonRow[]): Promise<ChangeView[]> {
  const aligned = new Map(rows.filter((row) => row.state === 'aligned').map((row) => [row.id, row]))
  const changes = await listChanges(organizationId, [...aligned.keys()])
  return changes
    .flatMap((change) => {
      const comparison = aligned.get(change.comparisonId)
      return comparison ? [changeView(change, comparison)] : []
    })
    .sort((a, b) => a.page - b.page || a.foundAt - b.foundAt)
}

/** What the new revision did at each annotation that asked for something; a page that did not align answers nothing. */
export function answersOf(rows: readonly RevisionComparisonRow[]): AnswerView[] {
  return rows.filter((row) => row.state === 'aligned').flatMap((row) => row.answers.map((answer) => ({ ...answer })))
}

async function revisionFacts(
  session: AuthorizedSession,
  documentId: string,
  first: RevisionComparisonRow | undefined
): Promise<RevisionFactsView | null> {
  if (!first?.versionId) return null
  const sameDocument = first.olderDocumentId === documentId
  const [version, older, directory] = await Promise.all([
    findDocumentVersion(first.versionId, documentId, session.organizationId),
    sameDocument && first.olderVersionId
      ? findDocumentVersion(first.olderVersionId, documentId, session.organizationId)
      : null,
    loadOrganizationDirectory(session.organizationId),
  ])
  const number = first.revisionNumber ?? version?.versionNumber ?? null
  return {
    number,
    olderNumber: older?.versionNumber ?? (number !== null && number > 1 ? number - 1 : null),
    uploadedBy: version?.createdBy ?? null,
    uploadedByName: version ? (directory.get(version.createdBy)?.name ?? null) : null,
    uploadedAt: version?.createdAt.toISOString() ?? null,
  }
}

export function unlistedOf(rows: readonly RevisionComparisonRow[], changes: readonly ChangeView[]): number {
  const listed = new Map<string, number>()
  for (const change of changes) listed.set(change.comparisonId, (listed.get(change.comparisonId) ?? 0) + 1)
  return rows
    .filter((row) => row.state === 'aligned')
    .reduce((sum, row) => sum + Math.max(0, row.differences - row.leftOut - (listed.get(row.id) ?? 0)), 0)
}

export const ASK_AGAIN_SECONDS: Record<ComparisonStatus, number | null> = { compared: null, none: null, comparing: 30, reading: 60 }

export function comparisonStatus(facts: { compared: boolean; comparing: boolean; reading: boolean }): ComparisonStatus {
  if (facts.comparing) return 'comparing'
  if (facts.compared) return 'compared'
  return facts.reading ? 'reading' : 'none'
}

async function comparisonRunning(organizationId: string, doc: Document): Promise<boolean> {
  const matching = { documentId: doc.id, ...(doc.publishedVersionId ? { versionId: doc.publishedVersionId } : {}) }
  return (await withTenant({ organizationId }, () => findOpenJobId({ kind: 'revision_changes', organizationId, matching }))) !== null
}

async function awaitsReading(organizationId: string, doc: Document): Promise<boolean> {
  const unread = doc.status === AWAITING_DECLARATION || IN_FLIGHT_DOCUMENT_STATUSES.has(doc.status)
  if (!unread) return false
  if (storedFilingChoice(doc)?.revisionOfId) return true
  if (!doc.publishedVersionId) return false
  const version = await findDocumentVersion(doc.publishedVersionId, doc.id, organizationId)
  return (version?.versionNumber ?? 1) > 1
}

export interface ComparedRevision {
  status: ComparisonStatus
  askAgainInSeconds: number | null
  current: RevisionComparisonRow[]
  changes: ChangeView[]
  unlisted: number
  pagesCut: boolean
}

export async function comparedRevision(organizationId: string, doc: Document): Promise<ComparedRevision> {
  const kept = await listComparisons(organizationId, doc.id)
  const current = currentComparisons(kept, doc.publishedVersionId ?? null)
  const [changes, comparing, reading] = await Promise.all([
    changesOf(organizationId, current),
    comparisonRunning(organizationId, doc),
    current.length > 0 ? false : awaitsReading(organizationId, doc),
  ])
  const status = comparisonStatus({ compared: current.length > 0, comparing, reading })
  return { status, askAgainInSeconds: ASK_AGAIN_SECONDS[status], current, changes, unlisted: unlistedOf(current, changes), pagesCut: current.length >= MAX_COMPARISONS_READ && current.length === kept.length }
}

export async function readRevisionChanges(session: AuthorizedSession, documentId: string): Promise<RevisionChangesResponse> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const [compared, bulkNotes] = await Promise.all([
    comparedRevision(session.organizationId, doc),
    listBulkNotes(session.organizationId, doc.id),
  ])
  const { current } = compared
  return {
    status: compared.status,
    askAgainInSeconds: compared.askAgainInSeconds,
    unlisted: compared.unlisted,
    pagesCut: compared.pagesCut,
    comparisons: current.map(comparisonView),
    changes: compared.changes,
    answers: answersOf(current),
    revision: await revisionFacts(session, doc.id, current[0]),
    bulkNotes: bulkNotes.map(bulkNoteView),
  }
}

type Older = Pick<RevisionChangesRequest, 'olderDocumentId' | 'olderVersionId'>

async function olderSideOf(session: AuthorizedSession, doc: Document, rows: readonly RevisionComparisonRow[]): Promise<Older | null> {
  const [row] = rows
  if (row) return { olderDocumentId: row.olderDocumentId, olderVersionId: row.olderVersionId }
  const version = doc.publishedVersionId ? await findDocumentVersion(doc.publishedVersionId, doc.id, session.organizationId) : null
  if (version && version.versionNumber > 1) return { olderDocumentId: doc.id }
  const [older] = (await loadRevisionLinks(session, [doc], await shelfReaderFor(session, doc))).get(doc.id)?.supersedes ?? []
  return older ? { olderDocumentId: older.id } : null
}

/** A comparison that broke off or never came is asked for again; one that ended with an answer is not. */
export async function compareAgain(session: AuthorizedSession, documentId: string): Promise<CompareAgainResponse> {
  const { organizationId, userId, email } = session
  const doc = await requireWritableDocument(session, documentId)
  const rows = currentComparisons(await listComparisons(organizationId, doc.id), doc.publishedVersionId ?? null)
  const broke = rows.some((row) => row.state === 'failed' && comparisonView(row).reasons.some(({ reason }) => WORTH_ANOTHER_RUN.has(reason)))
  if (rows.length > 0 && !broke) throw new ConflictError('This comparison has ended; another run would find the same.')
  const older = await olderSideOf(session, doc, rows)
  const job = older && planRevisionChanges({ organizationId, actorUserId: userId, actorEmail: email ?? null, documentId: doc.id, versionId: doc.publishedVersionId ?? null, ...older })
  if (!job) throw new ConflictError('There is no earlier revision to compare this drawing with.')
  return { queued: await queueRevisionChanges({ ...job, priority: BFF_JOB_PRIORITY.interactive }) }
}

/** A page the comparison could not align: the two grid points a person picked on each revision, and the job runs again. */
export async function alignByPoints(session: AuthorizedSession, documentId: string, body: unknown): Promise<AlignByPointsResponse> {
  const parsed = alignByPointsRequestSchema.parse(body)
  const doc = await requireWritableDocument(session, documentId)
  const current = currentComparisons(await listComparisons(session.organizationId, doc.id), doc.publishedVersionId ?? null)
  const page = current.find((row) => row.page === parsed.page)
  if (!page || page.state !== 'failed') throw new ConflictError('This page is not waiting for points to align it.')
  const points = { older: parsed.older, newer: parsed.newer }
  const picked = await pickComparisonPoints({
    organizationId: session.organizationId,
    comparisonId: page.id,
    points,
    pointsBy: session.userId,
  })
  if (!picked) throw new ConflictError('The comparison changed in the meantime.')
  const pair = {
    organizationId: session.organizationId,
    documentId: doc.id,
    versionId: picked.versionId,
    olderDocumentId: picked.olderDocumentId,
    olderVersionId: picked.olderVersionId,
  }
  const job = planRevisionChanges({ ...pair, actorUserId: session.userId, actorEmail: session.email ?? null }, { page: parsed.page, points })
  let queued = false
  try {
    queued = job ? await queueRevisionChanges(job) : false
  } finally {
    if (!queued) await releasePickedPages(pair, [parsed.page])
  }
  if (!queued) throw new ConflictError('These points were tried on this page already. Pick others.')
  return { queued }
}
