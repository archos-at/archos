import 'server-only'
import { runBimExtraction } from '@/lib/bim/service'
import type { BimExtractPayload, JobAttempt } from '@/lib/jobs-queue/types'
import { internalRead } from './document-reader'
import { findDocumentInOrg, markDocumentIngestFailed } from './repository'

export const MODEL_EXTRACTION_FAILED_MESSAGE = 'IFC extraction failed'

function backgroundJobOf(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object') return null
  const jobId = (metadata as Record<string, unknown>).bffJobId
  return typeof jobId === 'string' ? jobId : null
}

export async function runBimExtractJob(organizationId: string, payload: BimExtractPayload, attempt: JobAttempt): Promise<void> {
  const row = await findDocumentInOrg(payload.documentId, organizationId, internalRead('ingest'))
  if (!row || row.status !== 'processing' || row.fileId !== payload.fileId) return
  const backgroundJobId = backgroundJobOf(row.metadata) ?? attempt.jobId ?? null
  if (attempt.jobId && backgroundJobId !== attempt.jobId) return
  const owned = backgroundJobId ? { backgroundJobId } : undefined
  try {
    const outcome = await runBimExtraction({
      organizationId,
      projectId: payload.projectId,
      documentId: payload.documentId,
      filename: payload.filename,
      fileId: payload.fileId,
    })
    if (outcome.status === 'failed') {
      await markDocumentIngestFailed(payload.documentId, organizationId, outcome.error ?? MODEL_EXTRACTION_FAILED_MESSAGE, owned)
    }
  } catch (error) {
    if (attempt.last) {
      await markDocumentIngestFailed(payload.documentId, organizationId, MODEL_EXTRACTION_FAILED_MESSAGE, owned).catch(() => undefined)
    }
    throw error
  }
}
