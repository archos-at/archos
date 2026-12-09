import 'server-only'
import { and, asc, eq, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm'
import { announceIngestFailed, type FailedBy } from '@/lib/analytics/ingest-events'
import { getDb } from '@/lib/db'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { documentShelf } from '../shelf'
import { publishShelfChanged } from '../shelf-live'
import { documentVisibleTo, internalRead } from '../visibility'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { documents, type Document } from '@/lib/db/schema/documents'
import type { ReadingFailure } from '../reading-failure'
import { statusAccepts } from './mutations'

const BACKGROUND_JOB = sql`${documents.metadata} ->> 'bffJobId'`
const IN_THE_BIN = sql<boolean>`EXISTS (SELECT 1 FROM project_folders f WHERE f.id = ${documents.folderId} AND f.deleted_at IS NOT NULL)`

export async function organizationsOfDocuments(documentIds: readonly string[]): Promise<Map<string, string>> {
  if (documentIds.length === 0) return new Map()
  const db = getDb()
  const rows = await withPlatformAccess('file service push: finding the organization of each document it told about', () =>
    db
      .select({ id: documents.id, organizationId: documents.organizationId })
      .from(documents)
      .where(and(inArray(documents.id, [...documentIds]), documentVisibleTo(internalRead('ingest')))),
  )
  return new Map(rows.map((row) => [row.id, row.organizationId]))
}

export interface DeclarableDocument {
  document: Document
  inTheBin: boolean
  publishedFileId: string | null
  publishedContentHash: string | null
  digestFileId: string | null
}

export async function listDeclarableDocuments(organizationId: string, documentIds: readonly string[]): Promise<DeclarableDocument[]> {
  if (documentIds.length === 0) return []
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        document: documents,
        inTheBin: IN_THE_BIN,
        publishedFileId: sql<string | null>`(SELECT v.file_id::text FROM document_versions v WHERE v.id = documents.published_version_id)`,
        publishedContentHash: sql<string | null>`(SELECT v.content_hash FROM document_versions v WHERE v.id = documents.published_version_id)`,
        digestFileId: sql<string | null>`(SELECT m.digest_file_id::text FROM bim_models m WHERE m.document_id = documents.id)`,
      })
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          inArray(documents.id, [...documentIds]),
          documentVisibleTo(internalRead('ingest')),
        ),
      ),
  )
  return rows.map((row) => ({ ...row, inTheBin: Boolean(row.inTheBin) }))
}

export async function stampDeclarations(
  organizationId: string,
  stamps: ReadonlyArray<{ documentId: string; metadata: Record<string, unknown>; reads?: boolean }>,
): Promise<Map<string, number>> {
  const attempts = new Map<string, number>()
  if (stamps.length === 0) return attempts
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      for (const stamp of stamps) {
        const [row] = await tx
          .update(documents)
          .set({
            metadata: sql`coalesce(${documents.metadata}, '{}'::jsonb) || ${JSON.stringify(stamp.metadata)}::text::jsonb`,
            ...(stamp.reads ? { ingestAttempts: sql`coalesce(${documents.ingestAttempts}, 0) + 1` } : {}),
          })
          .where(and(eq(documents.id, stamp.documentId), eq(documents.organizationId, organizationId)))
          .returning({ attempts: documents.ingestAttempts })
        if (stamp.reads && row) attempts.set(stamp.documentId, Number(row.attempts))
      }
    }),
  )
  return attempts
}

export interface BackgroundWork {
  backgroundJobId: string
}

export function markDocumentIngestFailed(
  documentId: string,
  organizationId: string,
  reason: ReadingFailure,
  failedBy: FailedBy,
  from?: BackgroundWork,
): Promise<boolean> {
  return markFailed(documentId, organizationId, { errorMessage: reason, ingestFailureCategory: null, ingestRetryable: null }, failedBy, from)
}

export function markDocumentWithoutFile(documentId: string, organizationId: string, failedBy: FailedBy): Promise<boolean> {
  return markFailed(
    documentId,
    organizationId,
    { errorMessage: 'bytes_missing', ingestFailureCategory: 'deterministic', ingestRetryable: false },
    failedBy,
  )
}

async function markFailed(
  documentId: string,
  organizationId: string,
  failure: Pick<Document, 'errorMessage' | 'ingestFailureCategory' | 'ingestRetryable'>,
  failedBy: FailedBy,
  from?: BackgroundWork,
): Promise<boolean> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({ status: 'failed', ...failure, updatedAt: new Date() })
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          from ? and(eq(documents.status, 'processing'), sql`${BACKGROUND_JOB} = ${from.backgroundJobId}`) : statusAccepts('fail'),
        ),
      )
      .returning(),
  )
  if (!row) return false
  publishShelfChanged(organizationId, documentShelf(row))
  announceIngestFailed(organizationId, row, failedBy)
  return true
}

export interface StuckExtraction {
  id: string
  organizationId: string
  jobId: string
}

export async function listStuckExtractions(stranded: Date | { deadJobId: string }, limit: number): Promise<StuckExtraction[]> {
  const db = getDb()
  const rows = await withPlatformAccess('document sweep: finding rows whose model extraction job died', () =>
    db
      .select({ id: documents.id, organizationId: documents.organizationId, jobId: sql<string>`${BACKGROUND_JOB}` })
      .from(documents)
      .leftJoin(bffJobQueue, sql`${bffJobQueue.jobId} = nullif(${BACKGROUND_JOB}, '')::uuid`)
      .where(
        and(
          eq(documents.status, 'processing'),
          sql`${BACKGROUND_JOB} IS NOT NULL`,
          stranded instanceof Date ? lt(documents.updatedAt, stranded) : eq(bffJobQueue.jobId, stranded.deadJobId),
          or(isNull(bffJobQueue.jobId), eq(bffJobQueue.status, 'dead')),
          documentVisibleTo(internalRead('ingest')),
        ),
      )
      .orderBy(asc(documents.updatedAt))
      .limit(limit),
  )
  return rows
}

export interface IngestAnnouncementFacts {
  attempt: number | null
  uploadBatchId: string | null
  fileSize: number | null
}

export async function findIngestAnnouncementFacts(
  organizationId: string,
  documentIds: string[],
): Promise<Map<string, IngestAnnouncementFacts>> {
  const facts = new Map<string, IngestAnnouncementFacts>()
  if (documentIds.length === 0) return facts
  try {
    const rows = await withTenant({ organizationId }, () =>
      getDb()
        .select({
          id: documents.id,
          attempts: documents.ingestAttempts,
          uploadBatchId: documents.uploadBatchId,
          fileSize: documents.fileSize,
        })
        .from(documents)
        .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, documentIds), documentVisibleTo(internalRead('ingest')))),
    )
    for (const row of rows) {
      facts.set(row.id, {
        attempt: row.attempts === null || row.attempts === undefined ? null : Number(row.attempts),
        uploadBatchId: row.uploadBatchId ?? null,
        fileSize: row.fileSize === null || row.fileSize === undefined ? null : Number(row.fileSize),
      })
    }
  } catch (error) {
    console.debug('[posthog] could not read ingest facts', error)
  }
  return facts
}

const UNSETTLED: SQL = inArray(documents.status, ['uploaded', 'pending', 'processing'])

export async function listUnsettledDocuments(before: Date, limit: number): Promise<Document[]> {
  const db = getDb()
  return withPlatformAccess('document sweep: asking the file service about reads nobody heard back from', () =>
    db
      .select()
      .from(documents)
      .where(
        and(
          UNSETTLED,
          lt(documents.updatedAt, before),
          sql`${BACKGROUND_JOB} IS NULL`,
          sql`NOT ${IN_THE_BIN}`,
          documentVisibleTo(internalRead('ingest')),
        ),
      )
      .orderBy(asc(documents.updatedAt))
      .limit(limit),
  )
}

const STOPPABLE: SQL = inArray(documents.status, ['pending', 'processing'])

export async function markDocumentCancelled(documentId: string, organizationId: string): Promise<boolean> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({ status: 'cancelled', errorMessage: null, updatedAt: new Date() })
      .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId), STOPPABLE))
      .returning({ id: documents.id }),
  )
  return Boolean(row)
}
