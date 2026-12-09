import 'server-only'
import { announceIngestsFinished, type FinishedIngest, type SettledBy } from '@/lib/analytics/ingest-events'
import { declaredAtOf } from '@/lib/files/state-mapping'
import type { Document } from '@/lib/db/schema/documents'
import { findIngestAnnouncementFacts } from './repository'
import { documentShelf, shelfKey } from './shelf'
import { publishShelfChanged } from './shelf-live'

const FINISHED: ReadonlySet<string> = new Set(['completed', 'failed', 'quarantined'])

export async function announceSettledIngests(
  organizationId: string,
  settled: readonly Document[],
  metaByRow: Map<string, { pageCount?: number; chunkCount?: number }>,
  settledBy: SettledBy
): Promise<void> {
  const announced = settled.filter((row) => FINISHED.has(row.status))
  if (announced.length === 0) return
  const facts = await findIngestAnnouncementFacts(organizationId, announced.map((row) => row.id))
  const finished: FinishedIngest[] = announced.map((row) => ({
    documentId: row.id,
    filename: row.filename,
    declaredAt: declaredAtOf(row),
    status: row.status as FinishedIngest['status'],
    screening: row.screeningOutcome ?? undefined,
    pageCount: metaByRow.get(row.id)?.pageCount,
    chunkCount: metaByRow.get(row.id)?.chunkCount,
    errorMessage: row.errorMessage,
    failureCategory: row.ingestFailureCategory,
    retryable: row.ingestRetryable,
    quarantine: row.quarantine,
    attempt: facts.get(row.id)?.attempt,
    uploadId: facts.get(row.id)?.uploadBatchId,
    fileBytes: facts.get(row.id)?.fileSize,
  }))
  announceIngestsFinished(organizationId, finished, settledBy)
}

export function announceSettledShelves(organizationId: string, rows: readonly Document[]): void {
  const shelves = new Map<string, NonNullable<ReturnType<typeof documentShelf>>>()
  for (const row of rows) {
    const shelf = documentShelf(row)
    if (shelf) shelves.set(shelfKey(shelf), shelf)
  }
  for (const shelf of shelves.values()) publishShelfChanged(organizationId, shelf)
}
