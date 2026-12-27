import type { Translator } from '@/i18n/translate'
import { reminderOn } from '@/lib/annotations/due-day'
import { formatCalendarDay, localCalendarDay } from '@/lib/format'
import type { InboxItemView } from '@/lib/inbox/types'
import { isOpenRequest } from './inbox-queue'

export interface InboxDue {
  label: string
  urgency: 'overdue' | 'soon' | 'date'
}

export const dueDayOf = (item: InboxItemView): string | null => (isOpenRequest(item) ? (item.dueOn ?? null) : null)

export function isOverdue(item: InboxItemView, today: string = localCalendarDay()): boolean {
  const day = dueDayOf(item)
  return day !== null && reminderOn(day, today) === 'overdue'
}

export function inboxDue(item: InboxItemView, t: Translator, locale?: string, today: string = localCalendarDay()): InboxDue | null {
  const day = dueDayOf(item)
  if (day === null) return null
  const reminder = reminderOn(day, today)
  if (reminder === 'overdue') return { label: t('inbox.due.overdue'), urgency: 'overdue' }
  if (reminder === 'due_soon') return { label: t('inbox.due.soon'), urgency: 'soon' }
  return { label: t('inbox.due.on', { due: formatCalendarDay(day, locale) }), urgency: 'date' }
}
