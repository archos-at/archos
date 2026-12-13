import 'server-only'
import { FileMissingError } from '@/lib/api/errors'

export function fileOf(held: { fileId: string | null }): string {
  if (held.fileId === null) throw new FileMissingError()
  return held.fileId
}
