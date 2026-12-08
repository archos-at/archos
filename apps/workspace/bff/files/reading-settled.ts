import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import type { DbExecutor } from '../db/executor'
import { findDocumentInOrg } from '../documents/repository/lookup'
import { linkChosenRevision } from '../documents/revision-service'
import { internalRead } from '../documents/visibility'
import { enqueueJobIfAbsent } from '../jobs-queue/enqueue'
import type { ReadingSettledPayload } from '../jobs-queue/types'
import { projectReadings } from '../search/facets-projector'
import { files } from './client'
import { isSearchable, metadataOfLearned, storePageMapOf, storePermitRecordOf, supersededOf } from './learned'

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

export async function runReadingSettled(organizationId: string, payload: ReadingSettledPayload): Promise<void> {
  const [told] = await files.states(organizationId, [payload.documentId])
  if (!told || !isSearchable(told)) return
  const row = await findDocumentInOrg(payload.documentId, organizationId, internalRead('ingest'))
  if (!row || row.status !== 'completed') return
  await projectReadings(organizationId, [{ documentId: told.id, metadata: metadataOfLearned(told), superseded: supersededOf(told) }])
  await storePageMapOf(organizationId, told)
  await storePermitRecordOf(organizationId, told)
  await linkChosenRevision(organizationId, row)
}
