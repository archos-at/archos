import type { ServerListing } from '@/adapters/api/file-server-client'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { lastStep } from './address'

/** The files of a list whose names hold every word, the newest first, as the server will put them. Null when it has none. */
export function namedLike({ entries }: ServerListing, words: string): ServerListing | null {
  const found = entries
    .filter(({ kind, path }) => kind === 'file' && matchesEveryWord([lastStep(path)], words))
    .toSorted((one, other) => (other.modified ?? '').localeCompare(one.modified ?? ''))
  return found.length > 0 ? { entries: found, total: found.length, complete: false, next_offset: null } : null
}
