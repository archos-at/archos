import { INBOX_SETTLED_BY } from '@/lib/inbox/inbox-state'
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
  /** Put a question to the reader within the last day, so they may still be standing there. */
  askedJustNow: boolean
  matters: InboxMatter[]
}

const AGENT = ''

const DAY_MS = 86_400_000

const isFreshQuestion = (item: InboxItemView, now: number): boolean => INBOX_SETTLED_BY[item.type] === 'answer' && now - Date.parse(item.createdAt) < DAY_MS

/** Who is late first, colleagues before the agent, a question of today before what has time; then whoever waits longest. */
export function askersOf(requests: readonly InboxItemView[], news: readonly InboxItemView[], now: number = Date.now()): InboxAsker[] {
  const groups = new Map<string, InboxItemView[]>()
  for (const item of requests) groups.set(item.askedBy ?? AGENT, [...(groups.get(item.askedBy ?? AGENT) ?? []), item])
  return [...groups]
    .map(([key, items]) => ({
      key,
      userId: key === AGENT ? null : key,
      name: key === AGENT ? null : (items.find((item) => item.askedByName)?.askedByName ?? null),
      since: items.map((item) => item.createdAt).reduce((oldest, at) => (Date.parse(at) < Date.parse(oldest) ? at : oldest)),
      late: items.some((item) => isOverdue(item)),
      askedJustNow: items.some((item) => isFreshQuestion(item, now)),
      matters: mattersToDo(items, news),
    }))
    .sort((a, b) => Number(b.late) - Number(a.late) || Number(a.userId === null) - Number(b.userId === null) || Number(b.askedJustNow) - Number(a.askedJustNow) || Date.parse(a.since) - Date.parse(b.since))
}
