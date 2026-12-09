import { filesFailureSchema } from '../files-contract/zod.generated'

export const READING_FAILURES = [...filesFailureSchema.options, 'dispatch_failed', 'allowance_spent', 'extraction_failed'] as const

export type ReadingFailure = (typeof READING_FAILURES)[number]

const KNOWN: ReadonlySet<string> = new Set(READING_FAILURES)

function isReadingFailure(value: string): value is ReadingFailure {
  return KNOWN.has(value)
}

export function readingFailureOf(errorMessage: string | null | undefined): ReadingFailure | null {
  return errorMessage && isReadingFailure(errorMessage) ? errorMessage : null
}
