import { documentDisplayName } from '@/lib/documents/display-name'
import type { FileItem } from '../file-types'
import { nameWords } from './folder-query-match'

function olderRevisionNames(file: FileItem): string[] {
  const facts = file.revision
  if (!facts) return []
  return (facts.history ?? facts.supersedes).map((ref) => ref.filename)
}

export function fileMatchesQuery(file: FileItem, q: string, tagText: (tag: string) => string): boolean {
  const words = nameWords(q)
  if (words === '') return false
  const tags = file.tags ?? []
  return [
    documentDisplayName(file),
    file.filename,
    file.summary ?? '',
    ...tags,
    ...tags.map(tagText),
    ...(file.topics ?? []),
    ...olderRevisionNames(file),
  ].some((text) => nameWords(text).includes(words))
}
