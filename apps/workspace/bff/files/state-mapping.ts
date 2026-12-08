import type { Document, DocumentScreeningOutcome } from '../db/schema/documents'
import type { DocumentStatus } from '../documents/document-status'
import { CURRENT_INGEST_READER_VERSION, type IngestFailureCategory } from '../documents/retry-policy'
import type { StoredQuarantineVerdict } from '../upload-screening/quarantine'
import type { FilesDocument, FilesFailure, FilesVerdict } from '../files-contract.generated'

export const DECLARED_FILE_KEY = 'filesFile'
export const DECLARED_ROUND_KEY = 'filesRound'
export const READ_KEY = 'filesRead'
export const DECLARED_HASH_KEY = 'ingestContentHash'
const BACKGROUND_JOB_KEY = 'bffJobId'

export interface FailureFacts {
  category: IngestFailureCategory | null
  retryable: boolean | null
  readerVersion: string | null
}

export interface FilesStateChange {
  status: DocumentStatus
  errorMessage: string | null
  quarantine: StoredQuarantineVerdict | null
  failure: FailureFacts
  screeningOutcome?: DocumentScreeningOutcome
  screenedHash?: string | null
  judged?: { judgedHash: string | null; passed: boolean }
  metadata: Record<string, unknown>
}

const NO_FAILURE: FailureFacts = { category: null, retryable: null, readerVersion: null }

const FAILURES: Record<FilesFailure, { message: string; category: IngestFailureCategory; retryable: boolean }> = {
  encrypted: { message: 'This file is protected by a password and could not be read', category: 'deterministic', retryable: false },
  unreadable: { message: 'This file could not be read', category: 'deterministic', retryable: false },
  unsupported: { message: 'Files of this kind cannot be read', category: 'deterministic', retryable: false },
  bytes_missing: { message: 'The stored file could not be found', category: 'transient', retryable: true },
  refused: { message: 'The model provider refused to read this file', category: 'configuration', retryable: true },
  crashed: { message: 'Reading this file stopped unexpectedly', category: 'transient', retryable: true },
  gave_up: { message: 'Reading this file waited too long for a service that did not answer', category: 'transient', retryable: true },
}

export function failureMessageOf(reason: FilesFailure): string {
  return FAILURES[reason].message
}

export function metadataOf(row: Pick<Document, 'metadata'>): Record<string, unknown> {
  const metadata = row.metadata
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...(metadata as Record<string, unknown>) } : {}
}

function stringAt(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

export function declaredRoundOf(row: Pick<Document, 'metadata'>): number {
  const round = metadataOf(row)[DECLARED_ROUND_KEY]
  return typeof round === 'number' && Number.isInteger(round) && round >= 0 ? round : 0
}

function readOf(metadata: Record<string, unknown>): { file: string; round: number } | null {
  const read = metadata[READ_KEY]
  if (!read || typeof read !== 'object') return null
  const { file, round } = read as { file?: unknown; round?: unknown }
  return typeof file === 'string' && typeof round === 'number' ? { file, round } : null
}

export function sha256Of(hex: string): string {
  return hex.startsWith('sha256:') ? hex : `sha256:${hex}`
}

export function storedVerdictOf(verdict: FilesVerdict): StoredQuarantineVerdict {
  return {
    reasons: verdict.reasons.map((reason) => ({
      kind: reason.kind,
      count: reason.count,
      pages: reason.pages,
      pages_truncated: reason.pages_truncated,
      ...(reason.term ? { term: reason.term } : {}),
      ...(reason.sample ? { sample: reason.sample } : {}),
    })),
    checked: verdict.checked,
    after_transcription: verdict.after_transcription,
    ...(verdict.omitted > 0 ? { omitted: verdict.omitted } : {}),
  }
}

function kept(row: Pick<Document, 'status'>): DocumentStatus {
  return row.status === 'cancelled' ? 'cancelled' : 'stored'
}

function inFlight(row: Pick<Document, 'status'>, metadata: Record<string, unknown>, pushed: FilesDocument, status: DocumentStatus): DocumentStatus {
  const read = readOf(metadata)
  const placedOnly = row.status === 'completed' && read !== null && read.file === pushed.file && read.round === (pushed.round ?? 0)
  return placedOnly ? 'completed' : status
}

export function changeOf(row: Document, pushed: FilesDocument): FilesStateChange | null {
  const metadata = metadataOf(row)
  if (stringAt(metadata, DECLARED_FILE_KEY) !== pushed.file) return null
  if (row.status === 'quarantined' && pushed.state !== 'held') return null
  delete metadata[BACKGROUND_JOB_KEY]
  const judgedHash = stringAt(metadata, DECLARED_HASH_KEY)
  const settled = { errorMessage: null, quarantine: null, failure: NO_FAILURE, metadata }
  switch (pushed.state) {
    case 'held':
      return {
        status: 'quarantined',
        errorMessage: null,
        quarantine: storedVerdictOf(pushed.verdict),
        failure: { category: 'quarantined', retryable: false, readerVersion: CURRENT_INGEST_READER_VERSION },
        screeningOutcome: 'quarantined',
        judged: { judgedHash, passed: false },
        metadata,
      }
    case 'failed': {
      const failure = FAILURES[pushed.reason]
      return {
        status: 'failed',
        errorMessage: failure.message,
        quarantine: null,
        failure: { category: failure.category, retryable: failure.retryable, readerVersion: CURRENT_INGEST_READER_VERSION },
        metadata,
      }
    }
    case 'searchable':
      if (pushed.wanted === 'kept') return { ...settled, status: kept(row) }
      metadata[READ_KEY] = { file: pushed.file, round: pushed.round ?? 0 }
      return {
        ...settled,
        status: 'completed',
        ...(pushed.reading.screening.check === 'off' ? {} : { screeningOutcome: pushed.screened }),
        screenedHash: judgedHash,
        judged: { judgedHash, passed: pushed.reading.screening.check !== 'off' || row.screeningOutcome !== 'quarantined' },
      }
    case 'kept':
      return { ...settled, status: kept(row) }
    case 'queued':
    case 'waiting':
      return { ...settled, status: pushed.wanted === 'kept' ? kept(row) : inFlight(row, metadata, pushed, 'pending') }
    case 'reading':
      return { ...settled, status: pushed.wanted === 'kept' ? kept(row) : inFlight(row, metadata, pushed, 'processing') }
    case 'forgotten':
      return null
  }
}
