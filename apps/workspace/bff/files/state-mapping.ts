import type { Document, DocumentScreeningOutcome } from '../db/schema/documents'
import type { DocumentStatus } from '../documents/document-status'
import { readingFailureFactsOf } from '../documents/reading-failure'
import type { IngestFailureCategory } from '../documents/retry-policy'
import type { StoredQuarantineVerdict } from '../upload-screening/quarantine'
import type { FilesDocument, FilesVerdict } from '../files-contract/types.generated'
import { isFiledMail, isFiledUnread } from '@/shared/config/project-formats'

export const DECLARED_FILE_KEY = 'filesFile'
export const DECLARED_ROUND_KEY = 'filesRound'
export const READ_KEY = 'filesRead'
export const DECLARED_HASH_KEY = 'ingestContentHash'
export const MAIL_RELEASED_HASH_KEY = 'mailReleasedHash'
export const DECLARED_AT_KEY = 'filesReadDeclaredAt'
export const READING_KEY = 'filesReading'
const BACKGROUND_JOB_KEY = 'bffJobId'

export interface FailureFacts {
  category: IngestFailureCategory | null
  retryable: boolean | null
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

const NO_FAILURE: FailureFacts = { category: null, retryable: null }

export function metadataOf(row: Pick<Document, 'metadata'>): Record<string, unknown> {
  const metadata = row.metadata
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...(metadata as Record<string, unknown>) } : {}
}

function stringAt(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

export function declaredAtOf(row: Pick<Document, 'metadata'>): string | null {
  return stringAt(metadataOf(row), DECLARED_AT_KEY)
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

type Verdict = Pick<FilesStateChange, 'screeningOutcome' | 'screenedHash' | 'judged'>

/** Nothing ever reads a file that is only filed, so its verdict comes with the filing. A mail gets one only from a person. */
function verdictOfKept(row: Pick<Document, 'filename' | 'screeningOutcome' | 'metadata'>, judgedHash: string | null): Verdict {
  if (!isFiledUnread(row.filename) || row.screeningOutcome === 'quarantined') return {}
  const isMail = isFiledMail(row.filename)
  if (isMail && (judgedHash === null || stringAt(metadataOf(row), MAIL_RELEASED_HASH_KEY) !== judgedHash)) return {}
  return { screeningOutcome: isMail ? 'released' : 'unchecked', screenedHash: judgedHash, judged: { judgedHash, passed: true } }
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
        failure: { category: 'quarantined', retryable: false },
        screeningOutcome: 'quarantined',
        judged: { judgedHash, passed: false },
        metadata,
      }
    case 'failed':
      return {
        status: 'failed',
        errorMessage: pushed.reason,
        quarantine: null,
        failure: { category: readingFailureFactsOf(pushed.reason).category, retryable: pushed.read_again },
        metadata,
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
      return { ...settled, status: kept(row), ...verdictOfKept(row, judgedHash) }
    case 'queued':
    case 'waiting':
      return { ...settled, status: pushed.wanted === 'kept' ? kept(row) : inFlight(row, metadata, pushed, 'pending') }
    case 'reading':
      return { ...settled, status: pushed.wanted === 'kept' ? kept(row) : inFlight(row, metadata, pushed, 'processing') }
    case 'forgotten':
      return null
  }
}
