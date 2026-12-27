import { formatBoundedDigestWithKept } from '@/lib/knowledge/digest-format'
import { quoted, topicIndexLine as indexLineOf } from '@/lib/knowledge/topic-index'
import type { MemoryTopicCount } from '@/lib/memory-topics/topic'
import type { DigestItem } from './memory-service'

const DIGEST_HEADER = 'PROJECT_MEMORY v1'

function cleanTopic(topic: string | null | undefined): string | null {
  const clean = (topic ?? '').replace(/[[\]|]/g, ' ').replace(/\s+/g, ' ').trim()
  return clean === '' ? null : clean
}

function indexedTopics(
  items: readonly DigestItem[],
  shelf: readonly MemoryTopicCount[] | undefined
): MemoryTopicCount[] {
  const counts = new Map<string, number>()
  const add = (topic: string | null | undefined, count: number) => {
    const name = cleanTopic(topic)
    if (name) counts.set(name, (counts.get(name) ?? 0) + count)
  }
  for (const { name, count } of shelf ?? []) add(name, count)
  for (const item of items) {
    if (!shelf || (item.restrictedFolderIds?.length ?? 0) > 0) add(item.topic, 1)
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'de'))
}

export function topicIndexLine(items: readonly DigestItem[], shelf?: readonly MemoryTopicCount[]): string | null {
  return indexLineOf("topics of the project's memory, bounded", indexedTopics(items, shelf))
}

export const OFFICE_MEMORY_HEADER = 'OFFICE_MEMORY v1'

export const RECALLED_MEMORY_HEADER = 'RECALLED_MEMORY v1 (ranked for this question, beyond the standing notes)'

interface TopicDigestShape {
  header: string
  more: (omitted: number) => string
}

const PROJECT_SHAPE: TopicDigestShape = {
  header: DIGEST_HEADER,
  more: (omitted) =>
    `(+${omitted} weitere Notizen zu diesem Projekt, hier nicht gezeigt — frag nach, wenn eine davon zählen könnte.)`,
}

export const OFFICE_SHAPE: TopicDigestShape = {
  header: OFFICE_MEMORY_HEADER,
  more: (omitted) =>
    `(+${omitted} weitere Notizen des Büros, hier nicht gezeigt — frag nach, wenn eine davon zählen könnte.)`,
}

function headerFor(
  header: string,
  items: readonly DigestItem[],
  shelf: readonly MemoryTopicCount[] | undefined
): string {
  const index = topicIndexLine(items, shelf)
  return index ? `${header}\n${index}` : header
}

function tagsOf(item: DigestItem): string[] {
  const topic = cleanTopic(item.topic)
  return [
    ...(topic ? [quoted(topic)] : []),
    ...(item.scope === 'organization' ? ['org-wide'] : []),
    ...(item.restrictedFolderIds && item.restrictedFolderIds.length > 0 ? ['restricted'] : []),
    item.kind,
    item.confidence,
    item.verification,
  ]
}

function fitTopicDigest<T extends DigestItem & { tags: string[] }>(
  shape: TopicDigestShape,
  lines: T[],
  omitted: number,
  maxChars: number,
  shelf: readonly MemoryTopicCount[] | undefined
): string | null {
  let kept = formatBoundedDigestWithKept(shape.header, lines, maxChars).kept
  while (kept.length > 0) {
    const notes = formatBoundedDigestWithKept(headerFor(shape.header, kept, shelf), kept, Number.POSITIVE_INFINITY).digest ?? ''
    const notShown = omitted + lines.length - kept.length
    const digest = notShown > 0 ? `${notes}\n${shape.more(notShown)}` : notes
    if (digest.length <= maxChars || (kept.length === 1 && notes.length <= maxChars)) return digest
    kept = kept.slice(0, -1)
  }
  return null
}

export function formatTopicDigest(
  items: readonly DigestItem[],
  omitted: number,
  maxChars: number,
  shelf?: readonly MemoryTopicCount[],
  shape: TopicDigestShape = PROJECT_SHAPE
): string | null {
  const lines = items.filter((item) => item.content.trim()).map((item) => ({ ...item, tags: tagsOf(item) }))
  return fitTopicDigest(shape, lines, omitted, maxChars, shelf)
}

export function formatRecalledLines(items: readonly DigestItem[], maxChars: number): string | null {
  return formatBoundedDigestWithKept(
    RECALLED_MEMORY_HEADER,
    items.map((item) => ({ ...item, tags: tagsOf(item) })),
    maxChars
  ).digest
}
