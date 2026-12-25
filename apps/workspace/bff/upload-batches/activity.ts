import 'server-only'
import type { UploadBatch } from '@/lib/db/schema/upload-batches'
import { markUploadBatchActive } from './repository'

export const ABANDONED_AFTER_MS = 30 * 60_000

type BatchKey = Pick<UploadBatch, 'id' | 'organizationId'>

/** An unchanged file leaves no trace on any document, so the batch it was sent to has to be told apart from an abandoned one here. */
export async function recordBatchActivity({ id, organizationId }: BatchKey): Promise<void> {
  try {
    await markUploadBatchActive(organizationId, id, new Date())
  } catch (error) {
    console.warn(`[upload-batches] the activity of batch ${id} was not noted; its documents decide:`, error)
  }
}
