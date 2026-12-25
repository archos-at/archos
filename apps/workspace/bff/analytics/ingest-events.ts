import { readingFailureOf } from '@/lib/documents/reading-failure'
import type { Document } from '@/lib/db/schema/documents'
import { SCREENING_DETECTORS } from '@/lib/upload-screening/policy'
import { captureServer, getPosthogServer } from './posthog-server'

export type FailedBy = 'declaration' | 'extraction' | 'sweep' | 'copy_job'

export type SettledBy = 'push' | 'read' | FailedBy

export interface FinishedIngest {
  documentId: string
  filename: string
  declaredAt?: string | null
  status: 'completed' | 'failed' | 'quarantined'
  screening?: string
  pageCount?: number
  chunkCount?: number
  attempt?: number | null
  uploadId?: string | null
  fileBytes?: number | null
  errorMessage?: string | null
  failureCategory?: string | null
  retryable?: boolean | null
  quarantine?: { reasons: ReadonlyArray<{ kind: string }> } | null
}

export const failureReasonOf = (ingest: Pick<FinishedIngest, 'status' | 'errorMessage'>): string | undefined =>
  ingest.status === 'failed' ? (readingFailureOf(ingest.errorMessage) ?? 'unknown') : undefined

export const SCREENING_NOT_RUN = 'not_run'

const HOLD_KINDS: ReadonlySet<string> = new Set(['term', ...SCREENING_DETECTORS])

export const holdKindsOf = (verdict: FinishedIngest['quarantine']): string => {
  const kinds = new Set((verdict?.reasons ?? []).map(({ kind }) => (HOLD_KINDS.has(kind) ? kind : 'other')))
  return kinds.size === 0 ? 'unknown' : [...kinds].sort().join(',')
}

const EXTENSION = /^[a-z0-9]{1,8}$/

export const fileTypeOf = (filename: string): string => {
  const dot = filename.lastIndexOf('.')
  if (dot === -1) return 'none'
  const extension = filename.slice(dot + 1).toLowerCase()
  return EXTENSION.test(extension) ? extension : 'other'
}

const durationSince = (declaredAt: string | null | undefined, now: number): number | undefined => {
  if (!declaredAt) return undefined
  const declared = Date.parse(declaredAt)
  return Number.isFinite(declared) ? Math.max(0, now - declared) : undefined
}

const FAILURE_CAPTURE_BURST = 5
const FAILURE_CAPTURE_WINDOW_MS = 5 * 60_000
let failureWindows = new Map<string, { startedAt: number; count: number }>()

export const resetIngestFailureLimiterForTests = (): void => {
  failureWindows = new Map()
}

class IngestFailedError extends Error {
  override name = 'IngestFailedError'
}

const NOT_A_FAULT: ReadonlySet<string> = new Set(['allowance_spent'])

const captureIngestFailure = (organizationId: string, ingest: FinishedIngest, settledBy: SettledBy, now: number): void => {
  const posthog = getPosthogServer()
  if (!posthog) return
  const reason = failureReasonOf(ingest) ?? 'unknown'
  if (NOT_A_FAULT.has(reason)) return
  const window = failureWindows.get(reason)
  if (!window || now - window.startedAt >= FAILURE_CAPTURE_WINDOW_MS) failureWindows.set(reason, { startedAt: now, count: 1 })
  else if (++window.count > FAILURE_CAPTURE_BURST) return
  try {
    posthog.captureException(new IngestFailedError(`document ingest failed: ${reason}`), {
      properties: {
        source: 'bff-ingest-reconcile',
        organization_id: organizationId,
        document_id: ingest.documentId,
        error_reason: reason,
        error_category: ingest.failureCategory ?? undefined,
        retryable: ingest.retryable ?? undefined,
        attempt: ingest.attempt ?? undefined,
        file_type: fileTypeOf(ingest.filename),
        settled_by: settledBy,
      },
    })
  } catch (failure) {
    console.debug('[posthog] could not queue an ingest failure', failure)
  }
}

export function announceIngestStarted(
  organizationId: string,
  started: { documentId: string; filename: string; attempt: number | null; round: number }
): void {
  captureServer({
    event: 'document_ingest_started',
    distinctId: null,
    organizationId,
    properties: {
      document_id: started.documentId,
      round: started.round,
      file_type: fileTypeOf(started.filename),
      attempt: started.attempt ?? undefined,
    },
  })
}

export function announceIngestsFinished(
  organizationId: string,
  finished: FinishedIngest[],
  settledBy: SettledBy,
  now = Date.now()
): void {
  for (const ingest of finished) {
    captureServer({
      event: 'document_ingest_finished',
      distinctId: null,
      organizationId,
      properties: {
        document_id: ingest.documentId,
        upload_id: ingest.uploadId ?? undefined,
        file_bytes: ingest.fileBytes ?? undefined,
        attempt: ingest.attempt ?? undefined,
        status: ingest.status,
        screening: ingest.screening ?? SCREENING_NOT_RUN,
        hold_kinds: ingest.status === 'quarantined' ? holdKindsOf(ingest.quarantine) : undefined,
        error_reason: failureReasonOf(ingest),
        error_category: ingest.status === 'failed' ? (ingest.failureCategory ?? undefined) : undefined,
        retryable: ingest.retryable ?? undefined,
        file_type: fileTypeOf(ingest.filename),
        page_count: ingest.pageCount,
        chunk_count: ingest.chunkCount,
        duration_ms: durationSince(ingest.declaredAt, now),
        settled_by: settledBy,
      },
    })
    if (ingest.status === 'failed') captureIngestFailure(organizationId, ingest, settledBy, now)
  }
}

export type FailedDocument = Pick<
  Document,
  'id' | 'filename' | 'errorMessage' | 'ingestFailureCategory' | 'ingestRetryable' | 'ingestAttempts' | 'uploadBatchId' | 'fileSize'
>

const countOf = (value: number | null | undefined): number | null => (value === null || value === undefined ? null : Number(value))

export function announceIngestFailed(organizationId: string, failed: FailedDocument, failedBy: FailedBy): void {
  announceIngestsFinished(
    organizationId,
    [
      {
        documentId: failed.id,
        filename: failed.filename,
        status: 'failed',
        errorMessage: failed.errorMessage,
        failureCategory: failed.ingestFailureCategory,
        retryable: failed.ingestRetryable,
        attempt: countOf(failed.ingestAttempts),
        uploadId: failed.uploadBatchId,
        fileBytes: countOf(failed.fileSize),
      },
    ],
    failedBy
  )
}

export type UploadSource = 'web' | 'mail' | 'chat' | 'agent'

export type UploadShelf = 'project' | 'office_shelf' | 'personal_shelf'

export const uploadShelfOf = (kind: 'project' | 'office_shelf' | 'personal'): UploadShelf =>
  kind === 'personal' ? 'personal_shelf' : kind

export function announceDocumentUploaded(
  organizationId: string,
  userId: string,
  upload: {
    source: UploadSource
    filename: string
    documentId: string
    uploadId?: string | null
    replaced?: boolean
    shelf?: UploadShelf
  }
): void {
  captureServer({
    event: 'document_uploaded',
    distinctId: userId,
    organizationId,
    properties: {
      source: upload.source,
      file_count: 1,
      document_id: upload.documentId,
      upload_id: upload.uploadId ?? undefined,
      file_type: fileTypeOf(upload.filename),
      replaced: upload.replaced ?? false,
      shelf: upload.shelf,
    },
  })
}
