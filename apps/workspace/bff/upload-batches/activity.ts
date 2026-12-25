import 'server-only'
import { getCachedOrRefuse, setCached } from '@/lib/cache'

export const ABANDONED_AFTER_MS = 30 * 60_000

const keyOf = (batchId: string) => `upload-batch-activity:${batchId}`

/** An unchanged file leaves no trace on any row, so the batch it was sent to has to be told apart from an abandoned one here. */
export async function recordBatchActivity(batchId: string): Promise<void> {
  await setCached(keyOf(batchId), true, ABANDONED_AFTER_MS)
}

export async function tookAFileLately(batchId: string): Promise<boolean> {
  try {
    return await getCachedOrRefuse(keyOf(batchId), ABANDONED_AFTER_MS, async () => false, () => false)
  } catch (error) {
    console.warn(`[upload-batches] the activity of batch ${batchId} could not be read; its documents decide:`, error)
    return false
  }
}
