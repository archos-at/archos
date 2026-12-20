import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { offsetPageOf, pageOfList } from '@/lib/api/offset-page'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { listComparisons } from '@/lib/drawing-reviews/comparisons-repository'
import { comparedCounts } from '@/lib/drawing-reviews/current-comparisons'
import { listReviews, type ReviewRecord } from '@/lib/drawing-reviews/repository'
import { reviewView } from '@/lib/drawing-reviews/service'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { getAccessibleDocument } from './access'
import { deliveredFilename } from './agent-namespace'
import { uploadDocument } from './shelf-upload'
import { currentTitleBlock, stampedReading } from './revision-title-block'
import { asOfRevision, broughtBy, itemsOfRevision, revisionSpans, spanAt, type ChangeCount, type RevisionSpan } from './sheet-revision-facts'
import { listIssuedRevisions, listRevisionItems, type RevisionRow } from './sheet-revisions-repository'
import type {
  NextRevisionUploaded,
  OlderRevisionChoice,
  RevisionBrought,
  SheetRevision,
  SheetRevisionView,
  SheetRevisionsQuery,
  SheetRevisionsResponse,
} from './sheet-revisions-wire'

const NOTHING_BROUGHT: RevisionBrought = { changes: 0, correctionsDone: 0 }

function reviewOf(reviews: readonly ReviewRecord[], spans: readonly RevisionSpan[], span: RevisionSpan): ReviewRecord | null {
  return (
    reviews.find((review) => review.revisionNumber === span.number) ??
    reviews.find((review) => review.revisionNumber === null && spanAt(spans, review.startedAt)?.id === span.id) ??
    null
  )
}

interface Sheet {
  doc: Document
  rows: RevisionRow[]
  spans: RevisionSpan[]
  reviews: ReviewRecord[]
  items: Awaited<ReturnType<typeof listRevisionItems>>
  changes: ChangeCount[]
  names: ReadonlyMap<string, { name: string }>
  currentId: string | null
}

async function readSheet(session: AuthorizedSession, documentId: string): Promise<Sheet> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const [listed, items, comparisons, reviews, names] = await Promise.all([
    listIssuedRevisions(session.organizationId, doc.id),
    listRevisionItems(session.organizationId, doc.id),
    listComparisons(session.organizationId, doc.id),
    listReviews(session.organizationId, doc.id),
    loadOrganizationDirectory(session.organizationId),
  ])
  const { row: current } = await currentTitleBlock(session, doc, listed)
  const rows = current ? listed.map((row) => (row.id === current.id ? current : row)) : listed
  const changes = comparedCounts(comparisons, rows.map((row) => row.id))
  return { doc, rows, spans: revisionSpans(rows), reviews, items, changes, names, currentId: current?.id ?? null }
}

function revisionOf(sheet: Sheet, row: RevisionRow, brought: ReadonlyMap<string, RevisionBrought>): SheetRevision {
  const span = sheet.spans.find((candidate) => candidate.id === row.id)
  const review = span ? reviewOf(sheet.reviews, sheet.spans, span) : null
  return {
    versionId: row.id,
    number: row.versionNumber,
    current: row.id === sheet.currentId,
    titleBlock: stampedReading(row),
    uploadedBy: row.createdBy,
    uploadedByName: sheet.names.get(row.createdBy)?.name ?? null,
    uploadedAt: row.createdAt.toISOString(),
    currentFrom: (row.publishedAt ?? row.createdAt).toISOString(),
    note: row.changeNote?.trim() || null,
    review: review ? { id: review.id, dueOn: review.dueOn, closedAt: review.closedAt ? review.closedAt.toISOString() : null } : null,
    brought: brought.get(row.id) ?? NOTHING_BROUGHT,
  }
}

function revisionsOf(sheet: Sheet): SheetRevision[] {
  const brought = broughtBy(sheet.spans, sheet.items, sheet.changes)
  return sheet.rows.map((row) => revisionOf(sheet, row, brought))
}

export async function listSheetRevisions(session: AuthorizedSession, documentId: string, query: SheetRevisionsQuery = {}): Promise<SheetRevisionsResponse> {
  const sheet = await readSheet(session, documentId)
  const { rows, nextCursor } = pageOfList(revisionsOf(sheet), offsetPageOf(query))
  return { documentId: sheet.doc.id, revisions: rows, nextCursor }
}

/** One revision as it stood: its review read-only, and its items as they were once the next revision had dealt with them. */
export async function readSheetRevision(session: AuthorizedSession, documentId: string, versionId: string): Promise<SheetRevisionView> {
  const sheet = await readSheet(session, documentId)
  const row = sheet.rows.find((candidate) => candidate.id === versionId)
  const span = sheet.spans.find((candidate) => candidate.id === versionId)
  if (!row || !span) throw new NotFoundError('Revision not found')
  const review = reviewOf(sheet.reviews, sheet.spans, span)
  const asOf = asOfRevision(sheet.spans, span)
  return {
    documentId: sheet.doc.id,
    revision: revisionOf(sheet, row, broughtBy(sheet.spans, sheet.items, sheet.changes)),
    currentNumber: sheet.rows.find((candidate) => candidate.id === sheet.currentId)?.versionNumber ?? null,
    replacedAt: span.until ? span.until.toISOString() : null,
    asOf: asOf ? asOf.toISOString() : null,
    review: review ? reviewView(review) : null,
    items: itemsOfRevision(sheet.spans, sheet.items, versionId),
  }
}

/** Uploads a file as the next revision of this sheet, whatever its name: it lands on this document as its next version. */
export async function uploadNextRevision(
  session: AuthorizedSession,
  documentId: string,
  upload: File,
  olderRevision: OlderRevisionChoice,
  request: Request
): Promise<NextRevisionUploaded> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  if (doc.scope !== 'project' || !doc.projectId) throw new NotFoundError()
  const file = new File([upload], deliveredFilename(doc.filename), { type: upload.type })
  const uploaded = await uploadDocument(session, { projectId: doc.projectId, folderId: doc.folderId, file, onConflict: { replaces: doc.id }, olderRevision }, request)
  const revisions = revisionsOf(await readSheet(session, doc.id))
  return {
    documentId: doc.id,
    unchanged: uploaded.unchanged === true,
    revision: revisions.find((revision) => revision.current) ?? null,
    staleDraft: uploaded.staleDraft ?? null,
  }
}
