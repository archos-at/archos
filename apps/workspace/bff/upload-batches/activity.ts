import 'server-only'
import { getCachedOrRefuse, setCached } from '@/lib/cache'
import type { UploadBatch } from '@/lib/db/schema/upload-batches'

export const ABANDONED_AFTER_MS = 30 * 60_000

type BatchKey = Pick<UploadBatch, 'id' | 'organizationId'>

/** An unchanged file leaves no trace on any row, so the batch it was sent to has to be told apart from an abandoned one here. */
export async function recordBatchActivity({ id, organizationId }: BatchKey): Promise<void> {
  await setCached(`upload-batch-activity:${organizationId}:${id}`, true, ABANDONED_AFTER_MS)
}

export async function tookAFileLately({ id, organizationId }: BatchKey): Promise<boolean> {
  try {
    return await getCachedOrRefuse(`upload-batch-activity:${organizationId}:${id}`, ABANDONED_AFTER_MS, async () => false, () => false)
  } catch (error) {
    console.warn(`[upload-batches] the activity of batch ${id} could not be read; its documents decide:`, error)
    return false
  }
}
