import { documentReadFamily } from './document-status'

export const INGEST_FAILURE_CATEGORIES = ['transient', 'configuration', 'deterministic', 'quarantined', 'unknown'] as const

export type IngestFailureCategory = (typeof INGEST_FAILURE_CATEGORIES)[number]

export interface RetryFacts {
  status: string | null
  ingestFailureCategory?: string | null
  ingestRetryable?: boolean | null
}

export function parseIngestFailureCategory(value: unknown): IngestFailureCategory | null {
  return typeof value === 'string' && (INGEST_FAILURE_CATEGORIES as readonly string[]).includes(value)
    ? (value as IngestFailureCategory)
    : null
}

export function contentHashChanged(row: { contentHash?: string | null; metadata?: unknown }): boolean {
  const dispatched =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as { ingestContentHash?: unknown }).ingestContentHash
      : undefined
  return (
    typeof dispatched === 'string' &&
    dispatched.length > 0 &&
    typeof row.contentHash === 'string' &&
    row.contentHash.length > 0 &&
    row.contentHash !== dispatched
  )
}

export function canRetry(doc: RetryFacts, bytesChanged: boolean): boolean {
  if (documentReadFamily(doc.status) !== 'failed') return true
  if (parseIngestFailureCategory(doc.ingestFailureCategory) === 'quarantined') return false
  return bytesChanged || doc.ingestRetryable !== false
}

export function canRetryRow(row: RetryFacts & { contentHash?: string | null; metadata?: unknown }): boolean {
  return canRetry(row, contentHashChanged(row))
}

export function offeredForRetry<T extends object>(documents: readonly T[]): T[] {
  return documents.filter((document) => (document as Record<string, unknown>).retryable !== false)
}
