'use client'

import type { JSX, ReactNode } from 'react'
import { useMemo } from 'react'
import { CircleCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import type { UseInboxListResult } from '../hooks/use-inbox'
import type { UseWaitingOnResult } from '../hooks/use-waiting-on'
import type { InboxMatter, InboxProjectNews } from '../lib/inbox-matters'
import { InboxNewsBlock } from './InboxNews'
import { InboxPartHeading } from './InboxPartHeading'
import { InboxQueueSkeleton } from './InboxSkeleton'
import { InboxWaitingOn } from './InboxWaitingOn'

export interface InboxDeskProps {
  toDo: readonly InboxMatter[]
  changed: readonly InboxProjectNews[]
  openItem: InboxItemView | null
  requests: UseInboxListResult
  news: UseInboxListResult
  waitingOn: UseWaitingOnResult
  onFinishBlock: (block: InboxProjectNews) => void
  renderMatter: (matter: InboxMatter) => ReactNode
}

export function InboxDesk({ toDo, changed, openItem, requests, news, waitingOn, onFinishBlock, renderMatter }: InboxDeskProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const openKey = useMemo(() => changed.flatMap((block) => block.matters).find((matter) => matter.news.some((item) => item.id === openItem?.id))?.key ?? null, [changed, openItem])
  return (
    <div className="grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_1fr]">
      <section aria-labelledby="inbox-needs" className="min-w-0" data-testid="inbox-needs">
        <InboxPartHeading id="inbox-needs" title={t('inbox.needs.title')} count={toDo.length} />
        {requests.loading ? (
          <InboxQueueSkeleton />
        ) : requests.error ? (
          <EmptyState title={t('inbox.errors.loadFailed')} />
        ) : toDo.length === 0 ? (
          <p className="text-muted-foreground flex items-center gap-2.5 py-4 text-sm" data-testid="inbox-needs-empty">
            <CircleCheck aria-hidden className="size-4 shrink-0" />
            {t('inbox.needs.empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-2 pt-2">
            {toDo.map((matter) => (
              <li key={matter.key}>{renderMatter(matter)}</li>
            ))}
          </ul>
        )}
        <More list={requests} />
      </section>

      <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <InboxWaitingOn {...waitingOn} />
      </aside>

      <section aria-labelledby="inbox-changed" className="flex min-w-0 flex-col gap-3" data-testid="inbox-changed">
        <InboxPartHeading id="inbox-changed" title={t('inbox.news.title')} />
        {news.loading ? (
          <InboxQueueSkeleton />
        ) : news.error ? (
          <EmptyState title={t('inbox.errors.loadFailed')} />
        ) : changed.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('inbox.news.empty')}</p>
        ) : (
          changed.map((block) => (
            <InboxNewsBlock key={block.projectId ?? ''} block={block} onFinish={onFinishBlock} openKey={openKey}>
              {renderMatter}
            </InboxNewsBlock>
          ))
        )}
        <More list={news} />
      </section>
    </div>
  )
}

export function More({ list }: { list: Pick<UseInboxListResult, 'hasMore' | 'loadingMore' | 'loadMoreFailed' | 'loadMore'> }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  if (!list.hasMore) return null
  return (
    <div className="flex flex-col items-start gap-1 pt-3">
      <Button variant="ghost" size="sm" disabled={list.loadingMore} onClick={list.loadMore}>
        {list.loadingMore ? t('inbox.loadingMore') : t('inbox.loadMore')}
      </Button>
      {list.loadMoreFailed && (
        <p role="alert" className="text-error text-xs">
          {t('inbox.loadMoreFailed')}
        </p>
      )}
    </div>
  )
}
