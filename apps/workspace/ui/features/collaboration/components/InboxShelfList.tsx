'use client'

import type { JSX } from 'react'
import { useMemo } from 'react'
import { PresentRows } from '@/components/motion/presence-list'
import { LoadError } from '@/components/ui/load-error'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import type { UseInboxListResult } from '../hooks/use-inbox'
import { leadOf } from '../lib/inbox-lead'
import { formatReturn } from '../lib/inbox-return-time'
import { sectionsOf } from '../lib/inbox-sections'
import type { InboxShelf } from '../lib/inbox-tabs'
import { inboxEntryPlace } from './InboxEntry'
import { InboxEmpty } from './InboxEmpty'
import { InboxMore } from './InboxMore'
import { InboxRow } from './InboxRow'
import { InboxQueueSkeleton } from './InboxSkeleton'

export interface InboxShelfListProps {
  shelf: InboxShelf
  entries: readonly InboxItemView[]
  list: UseInboxListResult
  openId: string | null
  onPick: (item: InboxItemView) => void
}

/** What was put away stands item by item, since each was put away on its own. */
export function InboxShelfList({ shelf, entries, list, openId, onPick }: InboxShelfListProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const sections = useMemo(() => sectionsOf(shelf, entries), [shelf, entries])
  if (list.loading) return <InboxQueueSkeleton />
  if (list.error) return <LoadError title={t('inbox.errors.loadFailed')} onRetry={list.refresh} />
  if (entries.length === 0) return <InboxEmpty shelf={shelf} />
  return (
    <div className="arrives flex flex-col gap-5" data-testid="inbox-shelf">
      <PresentRows>
        {sections.map(({ key, items }) => (
          <section key={key} aria-label={t(`inbox.sections.${key}`)} data-testid={`inbox-section-${key}`}>
            <h2 className="text-muted-foreground pb-1 text-sm">{t(`inbox.sections.${key}`)}</h2>
            <ul className="-mx-3 flex flex-col">
              <PresentRows>
                {items.map((item) => {
                  const { lead } = leadOf(item, inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale).title)
                  return (
                    <li key={item.id}>
                      <InboxRow
                        testId="inbox-entry"
                        itemId={item.id}
                        current={item.id === openId}
                        title={lead}
                        under={inboxEntryPlace(item, t('inbox.page.personal'), lead)}
                        aside={shelf === 'later' && item.snoozedUntil ? formatReturn(item.snoozedUntil, locale) : formatRelativeTime(item.doneAt ?? item.updatedAt, locale, undefined, 'short')}
                        onPick={() => onPick(item)}
                      />
                    </li>
                  )
                })}
              </PresentRows>
            </ul>
          </section>
        ))}
      </PresentRows>
      <InboxMore list={list} />
    </div>
  )
}
