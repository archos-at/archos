'use client'

import type { JSX, ReactNode } from 'react'
import { useMemo } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { EmptyState } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import type { UseInboxListResult } from '../hooks/use-inbox'
import type { InboxMatter } from '../lib/inbox-matters'
import { sectionsOf } from '../lib/inbox-sections'
import type { InboxShelf } from '../lib/inbox-tabs'
import { More } from './InboxDesk'
import { InboxEmpty } from './InboxEmpty'
import { InboxQueueSkeleton } from './InboxSkeleton'

export interface InboxShelfListProps {
  shelf: InboxShelf
  entries: readonly InboxItemView[]
  list: UseInboxListResult
  renderMatter: (matter: InboxMatter) => ReactNode
}

/** What was put away stands item by item, since each was put away on its own. */
export function InboxShelfList({ shelf, entries, list, renderMatter }: InboxShelfListProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const sections = useMemo(() => sectionsOf(shelf, entries), [shelf, entries])
  if (list.loading) return <InboxQueueSkeleton />
  if (list.error) return <EmptyState title={t('inbox.errors.loadFailed')} />
  if (entries.length === 0) return <InboxEmpty shelf={shelf} />
  return (
    <div className="flex max-w-3xl flex-col gap-4" data-testid="inbox-shelf">
      {sections.map(({ key, items }) => (
        <section key={key} aria-label={t(`inbox.sections.${key}`)} data-testid={`inbox-section-${key}`}>
          <SectionLabel as="h2" className="block pb-1">
            {t(`inbox.sections.${key}`)}
          </SectionLabel>
          <ul className="-mx-2">
            {items.map((item) => (
              <li key={item.id}>{renderMatter({ key: item.id, requests: [item], news: [] })}</li>
            ))}
          </ul>
        </section>
      ))}
      <More list={list} />
    </div>
  )
}
