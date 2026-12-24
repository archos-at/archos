import 'server-only'
import { withSystemReader } from '@/lib/db/tenant-context'
import type { ReadingFailure } from './reading-failure'
import { markDocumentIngestFailed } from './repository/failing'
import { listStuckExtractions, type StuckBecause, type StuckExtraction } from './repository/ingest-state'

export const STUCK_AFTER_MINUTES = 15

export const STUCK_BATCH = 50

/** A job that never started read nothing, so the person may simply read again; one that died may have choked on the file. */
const FAILED_AS: Readonly<Record<StuckBecause, ReadingFailure>> = { job_lost: 'extraction_failed', never_started: 'dispatch_failed' }

export interface StuckProcessingSweepResult {
  checked: number
  failed: number
  gone: number
  errors: number
}

async function recoverRows(rows: StuckExtraction[]): Promise<StuckProcessingSweepResult> {
  const result: StuckProcessingSweepResult = { checked: rows.length, failed: 0, gone: 0, errors: 0 }
  for (const row of rows) {
    try {
      const failed = await withSystemReader(row.organizationId, 'ingestion-recovery', () =>
        markDocumentIngestFailed(row.id, row.organizationId, FAILED_AS[row.because], 'sweep', { backgroundJobId: row.jobId })
      )
      result[failed ? 'failed' : 'gone'] += 1
    } catch (error) {
      console.error('[documents] could not fail document', row.id, 'left at processing by an extraction that will not end', error)
      result.errors += 1
    }
  }
  return result
}

export async function recoverStuckProcessing(
  now: Date = new Date(),
  options: { staleMinutes?: number; batch?: number } = {}
): Promise<StuckProcessingSweepResult> {
  const before = new Date(now.getTime() - (options.staleMinutes ?? STUCK_AFTER_MINUTES) * 60_000)
  return recoverRows(await listStuckExtractions(before, options.batch ?? STUCK_BATCH))
}

export async function failDocumentsOfDeadJob(jobId: string): Promise<StuckProcessingSweepResult> {
  return recoverRows(await listStuckExtractions({ deadJobId: jobId }, STUCK_BATCH))
}
