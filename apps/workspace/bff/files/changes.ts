import 'server-only'
import type { SettledBy } from '../analytics/ingest-events'
import type { Document } from '../db/schema/documents'
import { announceSettledIngests, announceSettledShelves } from '../documents/announce-settled'
import { IN_FLIGHT_DOCUMENT_STATUSES } from '../documents/document-status'
import type { DocumentMetadata } from '../documents/reconcile-status/reading-metadata'
import { applyFilesState } from '../documents/repository/reconcile'
import { linkChosenRevision } from '../documents/revision-service'
import { projectReadings } from '../search/facets-projector'
import { onDocumentsSettled } from '../upload-batches/settle'
import type { FilesDocument } from '../files-contract.generated'
import { isSearchable, metadataOfLearned, storePageMapOf, storePermitRecordOf, supersededOf } from './learned'
import { changeOf } from './state-mapping'

export interface AppliedFilesDocument {
  before: Document
  after: Document
  told: FilesDocument
}

export interface AppliedEach {
  applied: AppliedFilesDocument[]
  refused: string[]
}

export async function applyEachFilesState(
  organizationId: string,
  told: readonly FilesDocument[],
  settledBy: SettledBy
): Promise<AppliedEach> {
  const outcomes = await Promise.allSettled(
    told.map((document) => applyFilesState(organizationId, document.id, document.revision, (row) => changeOf(row, document)))
  )
  const applied: AppliedFilesDocument[] = []
  const refused: string[] = []
  outcomes.forEach((outcome, index) => {
    const document = told[index]
    if (outcome.status === 'rejected') {
      console.warn(`[files] the state of ${document.id} was not applied and is asked for again`, outcome.reason)
      refused.push(document.id)
    } else if (outcome.value) {
      applied.push({ ...outcome.value, told: document })
    }
  })
  await settleApplied(organizationId, applied, settledBy)
  return { applied, refused }
}

export async function applyFilesStates(
  organizationId: string,
  told: readonly FilesDocument[],
  settledBy: SettledBy
): Promise<AppliedFilesDocument[]> {
  return (await applyEachFilesState(organizationId, told, settledBy)).applied
}

async function settleApplied(organizationId: string, applied: readonly AppliedFilesDocument[], settledBy: SettledBy): Promise<void> {
  const moved = applied.filter(({ before, after }) => before.status !== after.status)
  if (moved.length === 0) return
  announceSettledShelves(organizationId, moved.map(({ after }) => after))
  const settled = moved.filter(({ after }) => !IN_FLIGHT_DOCUMENT_STATUSES.has(after.status))
  if (settled.length === 0) return
  await onDocumentsSettled(organizationId, settled.map(({ after }) => ({ id: after.id, status: after.status })))

  const metaByRow = new Map<string, DocumentMetadata>()
  const read = settled.flatMap(({ after, told }) => (after.status === 'completed' && isSearchable(told) ? [told] : []))
  for (const document of read) metaByRow.set(document.id, metadataOfLearned(document))
  await announceSettledIngests(organizationId, settled.map(({ after }) => after), metaByRow, settledBy)
  if (read.length === 0) return
  await projectReadings(
    organizationId,
    read.map((document) => ({ documentId: document.id, metadata: metaByRow.get(document.id) ?? null, superseded: supersededOf(document) }))
  ).catch((error: unknown) => console.warn('[search] projecting settled readings failed', error))
  for (const { after } of settled) {
    if (after.status === 'completed') void linkChosenRevision(organizationId, after).catch((error: unknown) =>
      console.warn(`[files] the Fassung chosen at the upload of ${after.id} was not linked`, error)
    )
  }
  await Promise.all(
    read.flatMap((document) => [
      storePageMapOf(organizationId, document).catch((error: unknown) =>
        console.warn(`[files] the page map of ${document.id} was not stored`, error)
      ),
      storePermitRecordOf(organizationId, document).catch((error: unknown) =>
        console.warn(`[files] the permit record of ${document.id} was not stored`, error)
      ),
    ])
  )
}
