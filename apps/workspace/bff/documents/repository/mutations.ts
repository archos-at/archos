import 'server-only'
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { documents, type NewDocument } from '@/lib/db/schema/documents'
import { FILING_CHOICE_METADATA_KEY } from '../filing-choice-key'
import { statusesAccepting, type DocumentReadingEvent } from '../reading-lifecycle'
import { sameDispatch } from './reconcile'
import { mapDocumentInsertError, ReplacedDocumentGoneError } from '../unique-conflicts'
import { shelfDocumentsOf, type DocumentShelf } from '../shelf'
import {
  documentNamesLockKey,
  findLiveDocumentByFilename,
  type DocumentNamePlace,
  type LiveDocumentNameHolder,
} from './lookup-by-ref'
import { keptPersonFacts } from './person-facts'

export async function insertDocument(values: NewDocument): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId: values.organizationId }, () => db.insert(documents).values(values)).catch((error: unknown) => {
    throw mapDocumentInsertError(error, values.filename)
  })
}

export interface ReplacingFile {
  fileId: string
  fileSize: number
  contentType: string | null
  contentHash: string
  folderId: string | null
  createdBy: string
  uploadBatchId?: string | null
  metadata?: Record<string, unknown> | null
}

export async function replaceDocumentFile(organizationId: string, documentId: string, next: ReplacingFile): Promise<void> {
  const db = getDb()
  const updated = await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({
        fileId: next.fileId,
        fileSize: next.fileSize,
        contentType: next.contentType,
        contentHash: next.contentHash,
        createdBy: next.createdBy,
        status: 'uploaded',
        errorMessage: null,
        screeningOutcome: null,
        screenedHash: null,
        uploadBatchId: next.uploadBatchId ?? null,
        metadata: sql`${keptPersonFacts} || ${JSON.stringify(next.metadata ?? {})}::text::jsonb`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(documents.organizationId, organizationId),
          eq(documents.id, documentId),
          next.folderId === null ? isNull(documents.folderId) : eq(documents.folderId, next.folderId),
        ),
      )
      .returning({ id: documents.id }),
  )
  if (updated.length === 0) throw new ReplacedDocumentGoneError(documentId)
}

export async function deleteProjectDocument(
  documentId: string,
  organizationId: string,
  projectId: string,
): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .delete(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          eq(documents.projectId, projectId),
        ),
      ),
  )
}

export async function deleteShelfDocumentRow(
  documentId: string,
  organizationId: string,
  shelf: DocumentShelf,
): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db.delete(documents).where(and(eq(documents.id, documentId), shelfDocumentsOf(shelf, organizationId))),
  )
}

export async function setDocumentDisplayNameInFolder(
  organizationId: string,
  place: DocumentNamePlace,
  documentId: string,
  displayName: string | null,
  shownName: string,
): Promise<LiveDocumentNameHolder | null> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${documentNamesLockKey(organizationId, place)}, 0))`)
      const holder = await findLiveDocumentByFilename(organizationId, place, shownName, { excluding: documentId, executor: tx })
      if (holder) return holder
      await tx
        .update(documents)
        .set({ displayName, updatedAt: new Date() })
        .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId)))
      return null
    }),
  )
}

export const statusAccepts = (event: DocumentReadingEvent): SQL => inArray(documents.status, statusesAccepting(event))

export interface DispatchStart {
  ingestJobId: string | null
  fileId: string
}

export const unchangedSinceDispatch = (start: DispatchStart): SQL | undefined =>
  and(sameDispatch(start.ingestJobId), eq(documents.fileId, start.fileId))

export async function setDocumentIngestJob(
  documentId: string,
  organizationId: string,
  ingestJobId: string,
  filingChoice: Record<string, unknown> | null = null,
  start?: DispatchStart,
): Promise<boolean> {
  const db = getDb()
  const moved = await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({
        status: 'pending',
        metadata: sql`jsonb_strip_nulls(jsonb_build_object('ingestJobId', ${ingestJobId}::text, 'ingestContentHash', ${documents.contentHash}, ${FILING_CHOICE_METADATA_KEY}::text, ${filingChoice === null ? null : JSON.stringify(filingChoice)}::jsonb))`,
        ingestFailureCategory: null,
        ingestRetryable: null,
        ingestAttempts: sql`coalesce(${documents.ingestAttempts}, 0) + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          statusAccepts('dispatch'),
          start ? unchangedSinceDispatch(start) : undefined,
        ),
      )
      .returning({ id: documents.id }),
  )
  return moved.length > 0
}

export async function markDocumentNotIndexed(documentId: string, organizationId: string): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({ status: 'stored', updatedAt: new Date() })
      .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId), statusAccepts('unindex'))),
  )
}

export const PLACEMENT_REINGEST_MARKER = 'placementReingest'

export async function markDocumentProcessing(
  documentId: string,
  organizationId: string,
): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({
        status: 'processing',
        errorMessage: null,
        metadata: sql`coalesce(${documents.metadata}, '{}'::jsonb) - 'ingestJobId' - 'bffJobId' - ${PLACEMENT_REINGEST_MARKER}::text`,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId), statusAccepts('process'))),
  )
}

export async function setDocumentBackgroundJob(
  documentId: string,
  organizationId: string,
  jobId: string,
): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({ metadata: sql`coalesce(${documents.metadata}, '{}'::jsonb) || ${JSON.stringify({ bffJobId: jobId })}::text::jsonb` })
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          eq(documents.status, 'processing'),
        ),
      ),
  )
}
