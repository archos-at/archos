import 'server-only'
import type { SettledBy } from '@/lib/analytics/ingest-events'
import type { Document } from '@/lib/db/schema/documents'
import { applyFilesStates } from '@/lib/files/changes'
import { filesStatesOf } from '@/lib/files/states'
import { isSearchable, metadataOfLearned } from '@/lib/files/learned'
import type { FilesDocument } from '@/lib/files-contract.generated'
import { IN_FLIGHT_DOCUMENT_STATUSES } from './document-status'
import { inFlightOf } from './in-flight'
import type { DocumentMetadata } from './reconcile-status/reading-metadata'

export type { DocumentMetadata } from './reconcile-status/reading-metadata'

const MIRRORED = [
  'status',
  'errorMessage',
  'screeningOutcome',
  'screenedHash',
  'quarantine',
  'ingestFailureCategory',
  'ingestRetryable',
  'metadata',
  'updatedAt',
] as const satisfies ReadonlyArray<keyof Document>

export interface ReconcilableDocument {
  id: string
  status: string
}

export interface Reconciled {
  told: Map<string, FilesDocument>
  updated: Map<string, Document>
}

export async function reconcileWithFiles(
  organizationId: string,
  documentIds: readonly string[],
  settledBy: SettledBy
): Promise<Reconciled> {
  const told = await filesStatesOf(organizationId, [...new Set(documentIds)])
  const applied = await applyFilesStates(organizationId, told, settledBy)
  return {
    told: new Map(told.map((document) => [document.id, document])),
    updated: new Map(applied.map(({ after }) => [after.id, after])),
  }
}

function mirrored<T extends ReconcilableDocument>(row: T, updated: Document | undefined): T {
  if (!updated) return row
  const patch: Partial<Pick<Document, (typeof MIRRORED)[number]>> = {}
  for (const key of MIRRORED) if (key in row) Object.assign(patch, { [key]: updated[key] })
  return { ...row, ...patch }
}

export async function reconcileDocumentStatuses<T extends ReconcilableDocument>(
  rows: T[],
  organizationId: string,
  settledBy: SettledBy
): Promise<Array<T & DocumentMetadata>> {
  if (rows.length === 0) return []
  let reconciled: Reconciled
  try {
    reconciled = await reconcileWithFiles(organizationId, rows.map((row) => row.id), settledBy)
  } catch (error) {
    console.warn('[files] the file service could not be asked about the state of documents:', error)
    return rows.map((row) => ({ ...row, inFlight: null }))
  }
  return rows.map((row) => {
    const told = reconciled.told.get(row.id)
    const meta = told && isSearchable(told) ? metadataOfLearned(told) : {}
    const now = mirrored(row, reconciled.updated.get(row.id))
    return { ...now, ...meta, inFlight: told && IN_FLIGHT_DOCUMENT_STATUSES.has(now.status) ? inFlightOf(told) : null }
  })
}
