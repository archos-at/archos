import { documentDisplayName } from '@/lib/documents/display-name'
import { namesHold } from '@/lib/search/name-match'
import type { FileItem } from '../file-types'

function olderRevisionNames(file: FileItem): string[] {
  const facts = file.revision
  if (!facts) return []
  return (facts.history ?? facts.supersedes).map((ref) => ref.filename)
}

export function fileMatchesQuery(file: FileItem, q: string, tagText: (tag: string) => string): boolean {
  const tags = file.tags ?? []
  const names = [
    documentDisplayName(file),
    file.filename,
    file.summary ?? '',
    ...tags,
    ...tags.map(tagText),
    ...(file.topics ?? []),
    ...olderRevisionNames(file),
  ]
  return namesHold(names, q)
}
