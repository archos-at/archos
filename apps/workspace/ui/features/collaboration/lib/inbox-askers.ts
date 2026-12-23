import type { InboxItemView } from '@/lib/inbox/types'
import { isOverdue } from './inbox-due'
import { mattersToDo, type InboxMatter } from './inbox-matters'

/** Someone who cannot go on without the reader, and everything they wait for. */
export interface InboxAsker {
  key: string
  /** Null where nobody in particular asked, which is when the office's agent does. */
  userId: string | null
  name: string | null
  since: string
  late: boolean
  matters: InboxMatter[]
}

const AGENT = ''

export function askersOf(requests: readonly InboxItemView[], news: readonly InboxItemView[]): InboxAsker[] {
  const groups = new Map<string, InboxItemView[]>()
  for (const item of requests) groups.set(item.askedBy ?? AGENT, [...(groups.get(item.askedBy ?? AGENT) ?? []), item])
  return [...groups]
    .map(([key, items]) => ({
      key,
      userId: key === AGENT ? null : key,
      name: key === AGENT ? null : (items.find((item) => item.askedByName)?.askedByName ?? null),
      since: items.map((item) => item.createdAt).reduce((oldest, at) => (Date.parse(at) < Date.parse(oldest) ? at : oldest)),
      late: items.some((item) => isOverdue(item)),
      matters: mattersToDo(items, news),
    }))
    .sort((a, b) => Number(b.late) - Number(a.late) || Date.parse(a.since) - Date.parse(b.since))
}
