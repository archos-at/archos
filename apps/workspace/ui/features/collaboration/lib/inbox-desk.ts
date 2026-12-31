import { isStale } from '@/lib/inbox/inbox-stale'
import type { InboxItemView } from '@/lib/inbox/types'
import { askersOf, type InboxAsker } from './inbox-askers'
import { isPressing } from './inbox-due'
import { matterKeyOfItem, mattersToDo, type InboxMatter } from './inbox-matters'

export interface PressingMatter {
  asker: InboxAsker
  matter: InboxMatter
}

export interface InboxWaiting {
  /** Everyone who waits, as the bell counts them. */
  askers: InboxAsker[]
  /** What is due by tomorrow, whoever asked: it stands before all else as soon as more than one person waits. */
  pressing: PressingMatter[]
  /** The people again, without what already stands under `pressing`. */
  others: InboxAsker[]
  /** Proposals nobody took up: out of the way, and out of the count. */
  stale: InboxMatter[]
}

export function waitingOf(requests: readonly InboxItemView[], news: readonly InboxItemView[], now: number = Date.now()): InboxWaiting {
  const alive = new Set(requests.filter((item) => !isStale(item, now)).map(matterKeyOfItem))
  const waits = (item: InboxItemView): boolean => alive.has(matterKeyOfItem(item))
  const askers = askersOf(requests.filter(waits), news, now)
  const stale = mattersToDo(requests.filter((item) => !waits(item)), news)
  if (askers.length < 2) return { askers, pressing: [], others: askers, stale }
  const leads = (matter: InboxMatter): boolean => isPressing(matter.requests[0])
  const pressing = askers
    .flatMap((asker) => asker.matters.filter(leads).map((matter) => ({ asker, matter })))
    .sort((a, b) => (a.matter.requests[0].dueOn ?? '').localeCompare(b.matter.requests[0].dueOn ?? ''))
  const lifted = new Set(pressing.flatMap(({ matter }) => matter.requests))
  const others = askersOf(requests.filter((item) => waits(item) && !lifted.has(item)), news, now)
  return { askers, pressing, others, stale }
}
