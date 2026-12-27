import 'server-only'
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { type DocumentListCursor } from '../list-cursor'
import { declaredStatusesIn } from '../document-status'
import { documents, type Document } from '@/lib/db/schema/documents'
import { inMilliseconds } from '@/lib/db/predicates'
import { heldAtRest } from '../visibility'
import { cursorCreatedAtColumn } from './list'
import { dispatchedHash } from './reconcile'

export const QUARANTINE_LIST_LIMIT = 200

export interface QuarantineCursor {
  updatedAt: Date
  id: string
}

export async function listQuarantinedDocuments(
  organizationId: string,
  cursor: QuarantineCursor | null = null,
): Promise<Document[]> {
  const db = getDb()
  const updatedAt = inMilliseconds(documents.updatedAt)
  const after = cursor ? sql`(${updatedAt}, ${documents.id}) < (${cursor.updatedAt}, ${cursor.id}::uuid)` : undefined
  return withTenant({ organizationId }, () =>
    db
      .select()
      .from(documents)
      .where(and(eq(documents.organizationId, organizationId), heldAtRest(), after))
      .orderBy(desc(updatedAt), desc(documents.id))
      .limit(QUARANTINE_LIST_LIMIT),
  )
}

export const FAILED_INGEST_RESCAN_STATUSES = ['failed', 'uploaded'] as const

export function retryAllowedSql(): SQL {
  const failedStatuses = sql.join(
    declaredStatusesIn('failed').map((status) => sql`${status}`),
    sql`, `,
  )
  const bytesChanged = sql`(${dispatchedHash} IS NOT NULL AND ${documents.contentHash} IS NOT NULL AND ${documents.contentHash} <> ${dispatchedHash})`
  const refused = sql`(lower(${documents.status}) IN (${failedStatuses}) AND CASE
      WHEN ${documents.ingestFailureCategory} = 'quarantined' THEN true
      ELSE coalesce(${documents.ingestRetryable}, true) = false AND NOT coalesce(${bytesChanged}, false)
    END)`
  return sql`NOT coalesce(${refused}, false)`
}

export const FAILED_INGEST_PAGE_LIMIT = 100

function afterFailedWalkCursor(cursor: DocumentListCursor): SQL {
  const at = sql`(${cursor.createdAt}::timestamp AT TIME ZONE 'UTC')`
  return sql`(${documents.createdAt} > ${at} OR (${documents.createdAt} = ${at} AND ${documents.id} > ${cursor.id}::uuid))`
}

export interface FailedDocumentPage {
  ids: string[]
  nextCursor: DocumentListCursor | null
}

export async function listFailedDocumentPageInOrg(
  organizationId: string,
  { limit = FAILED_INGEST_PAGE_LIMIT, cursor }: { limit?: number; cursor?: DocumentListCursor | null } = {},
): Promise<FailedDocumentPage> {
  const bounded = Math.min(Math.max(1, Math.trunc(limit)), FAILED_INGEST_PAGE_LIMIT)
  const db = getDb()
  const fetched = await withTenant({ organizationId }, () =>
    db
      .select({ id: documents.id, cursorCreatedAt: cursorCreatedAtColumn })
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          inArray(documents.status, [...FAILED_INGEST_RESCAN_STATUSES]),
          retryAllowedSql(),
          ...(cursor ? [afterFailedWalkCursor(cursor)] : []),
        ),
      )
      .orderBy(asc(documents.createdAt), asc(documents.id))
      .limit(bounded + 1),
  )
  const hasMore = fetched.length > bounded
  const page = hasMore ? fetched.slice(0, bounded) : fetched
  const last = page.at(-1)
  return {
    ids: page.map((row) => row.id),
    nextCursor: hasMore && last ? { createdAt: last.cursorCreatedAt, id: last.id } : null,
  }
}

export async function markForRescreening(
  documentId: string,
  organizationId: string,
  contentHash: string
): Promise<boolean> {
  const db = getDb()
  const updated = await withTenant({ organizationId }, () =>
    db
      .update(documents)
      .set({
        status: 'uploaded',
        errorMessage: null,
        quarantine: null,
        screeningOutcome: sql`CASE WHEN ${documents.status} = 'quarantined' THEN 'quarantined' ELSE ${documents.screeningOutcome} END`,
        ingestFailureCategory: null,
        ingestRetryable: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.organizationId, organizationId),
          heldAtRest(),
          eq(documents.contentHash, contentHash)
        )
      )
      .returning({ id: documents.id })
  )
  return updated.length > 0
}
