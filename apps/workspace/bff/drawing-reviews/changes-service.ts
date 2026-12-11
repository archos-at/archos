import 'server-only'
import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import type { RevisionChangeRow } from '@/lib/db/schema/revision-changes'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { planRevisionChanges, queueRevisionChanges } from './changes-queue'
import {
  alignByPointsRequestSchema,
  comparisonReasonSchema,
  type AlignByPointsResponse,
  type AnswerView,
  type ChangeView,
  type ComparisonView,
  type RevisionChangesResponse,
  type RevisionFactsView,
} from './changes-wire'
import { listComparisons, pickComparisonPoints, releasePickedPages } from './comparisons-repository'
import { listChanges } from './revision-changes-repository'
import { listBulkNotes } from './repository'
import { bulkNoteView } from './service'

const pairKey = (row: RevisionComparisonRow): string =>
  `${row.versionId ?? ''}:${row.olderDocumentId}:${row.olderVersionId ?? ''}`

/** The pages of the newest comparison of the sheet as it is now: one pair of revisions, every page of it. */
export function currentComparisons(
  rows: readonly RevisionComparisonRow[],
  publishedVersionId: string | null
): RevisionComparisonRow[] {
  const ofNow = publishedVersionId ? rows.filter((row) => row.versionId === publishedVersionId) : [...rows]
  const newest = [...ofNow].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
  if (!newest) return []
  return ofNow.filter((row) => pairKey(row) === pairKey(newest)).sort((a, b) => a.page - b.page)
}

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

export async function readRevisionChanges(session: AuthorizedSession, documentId: string): Promise<RevisionChangesResponse> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const [rows, bulkNotes] = await Promise.all([
    listComparisons(session.organizationId, doc.id),
    listBulkNotes(session.organizationId, doc.id),
  ])
  const current = currentComparisons(rows, doc.publishedVersionId ?? null)
  return {
    comparisons: current.map(comparisonView),
    changes: await changesOf(session.organizationId, current),
    answers: answersOf(current),
    revision: await revisionFacts(session, doc.id, current[0]),
    bulkNotes: bulkNotes.map(bulkNoteView),
  }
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
