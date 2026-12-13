import 'server-only'
import type { SettledBy } from '@/lib/analytics/ingest-events'
import type { Document } from '@/lib/db/schema/documents'
import { applyFilesStates } from '@/lib/files/changes'
import { READING_KEY } from '@/lib/files/state-mapping'
import { rememberReading } from './repository/reconcile'
import { filesStatesOf } from '@/lib/files/states'
import { isSearchable, metadataOfLearned } from '@/lib/files/learned'
import type { FilesDocument } from '@/lib/files-contract/types.generated'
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

function readingOf(row: ReconcilableDocument): DocumentMetadata | null {
  const metadata = (row as { metadata?: unknown }).metadata
  const reading = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>)[READING_KEY] : undefined
  return reading && typeof reading === 'object' && !Array.isArray(reading) ? (reading as DocumentMetadata) : null
}

function knownWithoutAsking(row: ReconcilableDocument): boolean {
  if (IN_FLIGHT_DOCUMENT_STATUSES.has(row.status)) return false
  return row.status !== 'completed' || readingOf(row) !== null
}

async function rememberReadingsOf(organizationId: string, rows: readonly ReconcilableDocument[], reconciled: Reconciled): Promise<void> {
  const unremembered = rows.flatMap((row) => {
    const told = reconciled.told.get(row.id)
    if (!told || !isSearchable(told) || row.status !== 'completed' || readingOf(row) || reconciled.updated.has(row.id)) return []
    return [{ id: row.id, revision: told.revision, reading: { ...metadataOfLearned(told) } }]
  })
  await Promise.all(
    unremembered.map(({ id, revision, reading }) =>
      rememberReading(organizationId, id, revision, reading).catch((error: unknown) =>
        console.warn(`[files] the reading of ${id} was not kept on its row; the next read asks again`, error)
      )
    )
  )
}

export async function reconcileDocumentStatuses<T extends ReconcilableDocument>(
  rows: T[],
  organizationId: string,
  settledBy: SettledBy
): Promise<Array<T & DocumentMetadata>> {
  if (rows.length === 0) return []
  const asked = rows.filter((row) => !knownWithoutAsking(row))
  let reconciled: Reconciled = { told: new Map(), updated: new Map() }
  if (asked.length > 0) {
    try {
      reconciled = await reconcileWithFiles(organizationId, asked.map((row) => row.id), settledBy)
      await rememberReadingsOf(organizationId, asked, reconciled)
    } catch (error) {
      console.warn('[files] the file service could not be asked about the state of documents:', error)
    }
  }
  return rows.map((row) => {
    const told = reconciled.told.get(row.id)
    const now = mirrored(row, reconciled.updated.get(row.id))
    const meta = told && isSearchable(told) ? metadataOfLearned(told) : now.status === 'completed' ? (readingOf(now) ?? {}) : {}
    return { ...now, ...meta, inFlight: told && IN_FLIGHT_DOCUMENT_STATUSES.has(now.status) ? inFlightOf(told) : null }
  })
}
