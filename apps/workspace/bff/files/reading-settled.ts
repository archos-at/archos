import 'server-only'
import { findDocumentInOrg } from '../documents/repository/lookup'
import { documentShelf } from '../documents/shelf'
import { publishShelfChanged } from '../documents/shelf-live'
import { refreshRevisionLinkNames } from '../documents/revision-link-names'
import { linkChosenRevision } from '../documents/revision-service'
import { internalRead } from '../documents/visibility'
import type { JobAttempt, ReadingSettledPayload } from '../jobs-queue/types'
import { projectReadings } from '../search/facets-projector'
import { files } from './client'
import { isSearchable, metadataOfLearned, supersededOf } from './learned'
import { storePageMapOf, storePermitRecordOf } from './learned-records'

export async function runReadingSettled(organizationId: string, payload: ReadingSettledPayload, attempt: Pick<JobAttempt, 'last'>): Promise<void> {
  const [told] = await files.states(organizationId, [payload.documentId])
  if (!told || !isSearchable(told)) return
  const row = await findDocumentInOrg(payload.documentId, organizationId, internalRead('ingest'))
  if (!row || row.status !== 'completed') return
  const reading = { documentId: told.id, metadata: metadataOfLearned(told), superseded: supersededOf(told) }
  await projectReadings(organizationId, [reading])
  await storePageMapOf(organizationId, told)
  publishShelfChanged(organizationId, documentShelf(row))
  await storePermitRecordOf(organizationId, told)
  if (!(await linkChosenRevision(organizationId, row, attempt))) return
  await projectReadings(organizationId, [reading])
  await refreshRevisionLinkNames(row.collectionName)
  publishShelfChanged(organizationId, documentShelf(row))
}
