import { isRecord } from '@/lib/agent-api/json-record'
import { cappedText, oneOf } from './metadata-values'

export const NOT_READ_REASONS = [
  'still_reading',
  'unread',
  'held',
  'too_large',
  'missing',
  'not_reached',
  'pages',
] as const

export type NotReadReason = (typeof NOT_READ_REASONS)[number]

/** A file the answer could not open, or one it drew on with `pages` pages nobody could read. */
export interface FileNotRead {
  fileName: string
  reason: NotReadReason
  pages?: number
}

const MAX_FILES = 20
const MAX_NAME_CHARS = 256

function sanitizeFile(input: unknown): FileNotRead[] {
  if (!isRecord(input)) return []
  const fileName = cappedText(input.fileName ?? input.file_name, MAX_NAME_CHARS)
  const reason = oneOf(input.reason, NOT_READ_REASONS)
  if (!fileName || !reason) return []
  if (reason !== 'pages') return [{ fileName, reason }]
  const { pages } = input
  return typeof pages === 'number' && Number.isInteger(pages) && pages > 0 ? [{ fileName, reason, pages }] : []
}

export function sanitizeFilesNotRead(input: unknown): FileNotRead[] | undefined {
  if (!Array.isArray(input)) return undefined
  const files = input.slice(0, MAX_FILES).flatMap(sanitizeFile)
  return files.length > 0 ? files : undefined
}
