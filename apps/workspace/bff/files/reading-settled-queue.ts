import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import type { DbExecutor } from '../db/executor'
import { enqueueJobIfAbsent } from '../jobs-queue/enqueue'

const READING_SETTLED = '7b4e9c1a-2d63-4f85-a0e7-3c9b5d1f8e42'

export function readingSettledJobId(documentId: string, revision: number): string {
  return uuidv5(`${documentId}\0${revision}`, READING_SETTLED)
}

export async function queueReadingSettled(
  organizationId: string,
  documentId: string,
  revision: number,
  executor: DbExecutor
): Promise<boolean> {
  return enqueueJobIfAbsent(
    { kind: 'reading_settled', organizationId, jobId: readingSettledJobId(documentId, revision), payload: { documentId } },
    executor
  )
}
