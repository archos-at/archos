import 'server-only'
import type { SettledBy } from '../analytics/ingest-events'
import type { Document } from '../db/schema/documents'
import { announceSettledIngests, announceSettledShelves } from '../documents/announce-settled'
import { IN_FLIGHT_DOCUMENT_STATUSES } from '../documents/document-status'
import type { DocumentMetadata } from '../documents/reconcile-status/reading-metadata'
import { applyFilesState, type FilesStateSource } from '../documents/repository/reconcile'
import { onDocumentsSettled } from '../upload-batches/settle'
import type { FilesDocument } from '../files-contract/types.generated'
import { isSearchable, metadataOfLearned } from './learned'
import { queueReadingSettled } from './reading-settled-queue'
import { READING_KEY, changeOf, type FilesStateChange } from './state-mapping'

export interface AppliedFilesDocument {
  before: Document
  after: Document
  told: FilesDocument
}

function withReading(change: FilesStateChange | null, document: FilesDocument): FilesStateChange | null {
  if (!change) return null
  const metadata = { ...change.metadata }
  if (change.status === 'completed' && isSearchable(document)) metadata[READING_KEY] = metadataOfLearned(document)
  else delete metadata[READING_KEY]
  return { ...change, metadata }
}

export interface AppliedEach {
  applied: AppliedFilesDocument[]
  refused: string[]
}

export async function applyEachFilesState(
  organizationId: string,
  told: readonly FilesDocument[],
  settledBy: SettledBy,
  source: FilesStateSource = 'told'
): Promise<AppliedEach> {
  const outcomes = await Promise.allSettled(
    told.map((document) =>
      applyFilesState(
        organizationId,
        document.id,
        document.revision,
        (row) => withReading(changeOf(row, document), document),
        (after, tx) => (after.status === 'completed' && isSearchable(document) ? queueReadingSettled(organizationId, document.id, document.revision, tx) : Promise.resolve()),
        source
      )
    )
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
  settledBy: SettledBy,
  source: FilesStateSource = 'told'
): Promise<AppliedFilesDocument[]> {
  return (await applyEachFilesState(organizationId, told, settledBy, source)).applied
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
}
