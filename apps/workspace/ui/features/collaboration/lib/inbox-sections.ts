import { addCalendarDays, localCalendarDay } from '@/lib/format'
import type { InboxItemView } from '@/lib/inbox/types'
import type { InboxShelf } from './inbox-tabs'

export type InboxSectionKey = 'today' | 'yesterday' | 'week' | 'older' | 'tomorrow' | 'nextWeek' | 'further'

export interface InboxSection {
  key: InboxSectionKey
  items: InboxItemView[]
}

const DAYS_IN_WEEK = 7

const dayOf = (moment: string): string => localCalendarDay(new Date(moment))

function pastSection(moment: string, today: string): InboxSectionKey {
  const day = dayOf(moment)
  if (day >= today) return 'today'
  if (day === addCalendarDays(today, -1)) return 'yesterday'
  return day > addCalendarDays(today, -DAYS_IN_WEEK) ? 'week' : 'older'
}

function comingSection(moment: string, today: string): InboxSectionKey {
  const day = dayOf(moment)
  if (day <= today) return 'today'
  if (day === addCalendarDays(today, 1)) return 'tomorrow'
  return day < addCalendarDays(today, DAYS_IN_WEEK) ? 'nextWeek' : 'further'
}

const SECTION_OF: Record<InboxShelf, (item: InboxItemView, today: string) => InboxSectionKey> = {
  later: (item, today) => comingSection(item.snoozedUntil ?? item.updatedAt, today),
  done: (item, today) => pastSection(item.doneAt ?? item.updatedAt, today),
}

/** Cuts the list where its section changes and never reorders it, so the keyboard walks what the eye reads. */
export function sectionsOf(shelf: InboxShelf, items: readonly InboxItemView[], today: string = localCalendarDay()): InboxSection[] {
  const sections: InboxSection[] = []
  for (const item of items) {
    const key = SECTION_OF[shelf](item, today)
    const last = sections.at(-1)
    if (last?.key === key) last.items.push(item)
    else sections.push({ key, items: [item] })
  }
  return sections
}
