import type { Translator } from '@/i18n/translate'
import { readingFailureOf } from '@/lib/documents/reading-failure'

export function ingestFailureSentence(errorMessage: string | null | undefined, t: Translator): string {
  return t(`ingestFailure.${readingFailureOf(errorMessage) ?? 'unknown'}`)
}

export function failedWhileReading(file: { serverFileId?: string | null }): boolean {
  return Boolean(file.serverFileId)
}
