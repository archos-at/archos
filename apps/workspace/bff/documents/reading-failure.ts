import { filesFailureSchema } from '../files-contract/zod.generated'
import type { IngestFailureCategory } from './retry-policy'

export const READING_FAILURES = [...filesFailureSchema.options, 'dispatch_failed', 'allowance_spent', 'extraction_failed'] as const

export type ReadingFailure = (typeof READING_FAILURES)[number]

export interface ReadingFailureFacts {
  category: IngestFailureCategory
  retryable: boolean
}

const FACTS_OF: Record<ReadingFailure, ReadingFailureFacts> = {
  encrypted: { category: 'deterministic', retryable: false },
  unreadable: { category: 'deterministic', retryable: false },
  unsupported: { category: 'deterministic', retryable: false },
  bytes_missing: { category: 'transient', retryable: true },
  refused: { category: 'configuration', retryable: true },
  crashed: { category: 'transient', retryable: true },
  gave_up: { category: 'transient', retryable: true },
  dispatch_failed: { category: 'transient', retryable: true },
  allowance_spent: { category: 'configuration', retryable: true },
  extraction_failed: { category: 'unknown', retryable: true },
}

const KNOWN: ReadonlySet<string> = new Set(READING_FAILURES)

function isReadingFailure(value: string): value is ReadingFailure {
  return KNOWN.has(value)
}

export function readingFailureOf(errorMessage: string | null | undefined): ReadingFailure | null {
  return errorMessage && isReadingFailure(errorMessage) ? errorMessage : null
}

export function readingFailureFactsOf(reason: ReadingFailure): ReadingFailureFacts {
  return FACTS_OF[reason]
}
