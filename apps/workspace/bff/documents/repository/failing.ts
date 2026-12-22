import 'server-only'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import { announceIngestFailed, type FailedBy } from '@/lib/analytics/ingest-events'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { documents, type Document } from '@/lib/db/schema/documents'
import { documentShelf } from '../shelf'
import { publishShelfChanged } from '../shelf-live'
import { readingFailureFactsOf, type ReadingFailure } from '../reading-failure'
import { statusAccepts } from './mutations'

const { status, errorMessage, ingestRetryable } = documents

const ALREADY_WITHOUT_FILE = sql`(${status} = 'failed' AND ${errorMessage} IS NOT DISTINCT FROM 'bytes_missing' AND ${ingestRetryable} IS FALSE)`

const BACKGROUND_JOB = sql`${documents.metadata} ->> 'bffJobId'`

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
  const { category, retryable } = readingFailureFactsOf(reason)
  return markFailed(documentId, organizationId, { errorMessage: reason, ingestFailureCategory: category, ingestRetryable: retryable }, failedBy, from ? backgroundWorkIs(from) : statusAccepts('fail'))
}

function backgroundWorkIs(work: BackgroundWork): SQL | undefined {
  return and(eq(documents.status, 'processing'), sql`${BACKGROUND_JOB} = ${work.backgroundJobId}`)
}

export function markDocumentWithoutFile(documentId: string, organizationId: string, failedBy: FailedBy): Promise<boolean> {
  return markFailed(
    documentId,
    organizationId,
    { errorMessage: 'bytes_missing', ingestFailureCategory: 'deterministic', ingestRetryable: false },
    failedBy,
    and(statusAccepts('fail'), sql`NOT ${ALREADY_WITHOUT_FILE}`),
  )
}

async function markFailed(
  documentId: string,
  organizationId: string,
  failure: Pick<Document, 'errorMessage' | 'ingestFailureCategory' | 'ingestRetryable'>,
  failedBy: FailedBy,
  where: SQL | undefined,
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
          where,
        ),
      )
      .returning(),
  )
  if (!row) return false
  publishShelfChanged(organizationId, documentShelf(row))
  announceIngestFailed(organizationId, row, failedBy)
  return true
}
