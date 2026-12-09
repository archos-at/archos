import 'server-only'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { declareDocuments } from '@/lib/files/declaration'
import { onDocumentsSettled } from '@/lib/upload-batches/settle'
import type { FilesPriority } from '@/lib/files-contract/types.generated'
import { documentStatusFacts, IN_FLIGHT_DOCUMENT_STATUSES, type DocumentStatus } from './document-status'
import { INGEST_ALREADY_DONE, INGEST_NOT_ELIGIBLE, INGEST_RUNNING, INGEST_WOULD_FAIL_AGAIN } from './reingest-codes'
import { canRetryRow } from './retry-policy'
import { getAccessibleDocument } from './access'
import { reconcileDocumentStatuses } from './reconcile-status'
import { markDocumentCancelled } from './repository/ingest-state'
import type { CancelIngestResult } from './cancel-wire'

export type { CancelIngestOutcome, CancelIngestResult } from './cancel-wire'

export interface ReingestDocumentResult {
  id: string
  status: DocumentStatus
}

async function settledNow(session: AuthorizedSession, doc: Document): Promise<Document> {
  const [reconciled] = await reconcileDocumentStatuses([doc], session.organizationId, 'read')
  return reconciled ?? doc
}

export async function reingestDocument(
  session: AuthorizedSession,
  documentId: string,
  options: { priority?: FilesPriority } = {}
): Promise<ReingestDocumentResult> {
  const found = await getAccessibleDocument(session, documentId, 'write')
  const doc = IN_FLIGHT_DOCUMENT_STATUSES.has(found.status) ? await settledNow(session, found) : found

  const variant = documentStatusFacts(doc.status)?.variant
  const isIndexed = variant === 'success'
  const isRetryable = variant === 'destructive' || doc.status === 'uploaded'

  if (IN_FLIGHT_DOCUMENT_STATUSES.has(doc.status)) {
    throw new ConflictError('Ingestion is still running for this document', { status: doc.status, code: INGEST_RUNNING })
  }
  if (IN_FLIGHT_DOCUMENT_STATUSES.has(found.status) && !isRetryable) {
    throw new ConflictError(`Ingestion already ${doc.status} for this document`, { status: doc.status, code: INGEST_ALREADY_DONE })
  }
  if (isIndexed && doc.authoredBy !== 'user') {
    throw new ConflictError('Only documents a person uploaded can be re-read once indexed', {
      status: doc.status,
      code: INGEST_NOT_ELIGIBLE,
    })
  }
  if (!isIndexed && !isRetryable) {
    throw new ConflictError('This document is not in a state that can be re-ingested', {
      status: doc.status,
      code: INGEST_NOT_ELIGIBLE,
    })
  }
  if (isRetryable && !canRetryRow(doc)) {
    throw new ConflictError('Reading this file again would fail the same way', { status: doc.status, code: INGEST_WOULD_FAIL_AGAIN })
  }

  await declareDocuments(session.organizationId, [doc.id], { readAgain: true, priority: options.priority })
  const now = await getAccessibleDocument(session, documentId, 'write').catch((error: unknown) => {
    if (error instanceof NotFoundError) return doc
    throw error
  })
  return { id: doc.id, status: now.status }
}

export async function cancelDocumentIngest(session: AuthorizedSession, documentId: string): Promise<CancelIngestResult> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  if (!IN_FLIGHT_DOCUMENT_STATUSES.has(doc.status)) {
    return { id: doc.id, result: 'finished', status: doc.status }
  }
  if (!(await markDocumentCancelled(doc.id, session.organizationId))) {
    const settled = await getAccessibleDocument(session, documentId, 'write').catch(() => doc)
    return { id: doc.id, result: 'finished', status: settled.status }
  }
  await onDocumentsSettled(session.organizationId, [{ id: doc.id, status: 'cancelled' }])
  await declareDocuments(session.organizationId, [doc.id])
  const stopped = await getAccessibleDocument(session, documentId, 'write').catch(() => doc)
  return { id: doc.id, result: 'cancelled', status: stopped.status }
}
