import type { InboxItemView } from '@/lib/inbox/types'
import { earliestDueFirst } from './inbox-entry-order'

/** One plan, one recurring task, one chat: what the reader has to do about it, and what happened to it. */
export interface InboxMatter {
  key: string
  requests: InboxItemView[]
  news: InboxItemView[]
}

export interface InboxProjectNews {
  projectId: string | null
  projectName: string | null
  matters: InboxMatter[]
  itemIds: string[]
}

export const matterKeyOfItem = (item: InboxItemView): string => item.matterKey ?? item.id

const newestFirst = (items: readonly InboxItemView[]): InboxItemView[] => [...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))

function groupBy<K>(items: readonly InboxItemView[], keyOf: (item: InboxItemView) => K): Map<K, InboxItemView[]> {
  const groups = new Map<K, InboxItemView[]>()
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item])
  return groups
}

/** A matter stands where its most pressing request stands, and what happened to it stands with it. */
export function mattersToDo(requests: readonly InboxItemView[], news: readonly InboxItemView[]): InboxMatter[] {
  const newsOf = groupBy(newestFirst(news), matterKeyOfItem)
  return [...groupBy(earliestDueFirst(requests), matterKeyOfItem)].map(([key, items]) => ({ key, requests: items, news: newsOf.get(key) ?? [] }))
}

/** What happened where nothing waits on the reader, by project, the most recent project first. */
export function newsByProject(news: readonly InboxItemView[], toDo: readonly InboxMatter[]): InboxProjectNews[] {
  const waiting = new Set(toDo.map((matter) => matter.key))
  const rest = newestFirst(news).filter((item) => !waiting.has(matterKeyOfItem(item)))
  return [...groupBy(rest, (item) => item.projectId ?? null)].map(([projectId, items]) => ({
    projectId,
    projectName: items.find((item) => item.projectName)?.projectName ?? null,
    matters: [...groupBy(items, matterKeyOfItem)].map(([key, happened]) => ({ key, requests: [], news: happened })),
    itemIds: items.map((item) => item.id),
  }))
}
