'use client'

import type { JSX, ReactNode } from 'react'
import type { ArrivingUpload } from '@/adapters/api/upload-batches-client'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import type { UseInboxListResult } from '../hooks/use-inbox'
import type { UseWaitingOnResult } from '../hooks/use-waiting-on'
import type { InboxAsker } from '../lib/inbox-askers'
import type { InboxProjectNews } from '../lib/inbox-matters'
import { InboxAskers } from './InboxAskers'
import { InboxMore } from './InboxMore'
import { InboxNews } from './InboxNews'
import { InboxQueueSkeleton } from './InboxSkeleton'
import { InboxWaitingOn } from './InboxWaitingOn'

export interface InboxDeskProps {
  askers: readonly InboxAsker[]
  arriving: readonly ArrivingUpload[] | null
  changed: readonly InboxProjectNews[]
  openId: string | null
  viewerId: string | null
  requests: UseInboxListResult
  news: UseInboxListResult
  waitingOn: UseWaitingOnResult
  onPick: (item: InboxItemView) => void
  onPickUpload: (upload: ArrivingUpload) => void
  onSeenAll: () => void
}

function Part({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <section aria-labelledby={id} className="arrives border-base flex flex-col gap-3 border-t pt-5" data-testid={id}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id={id} className="text-lg font-medium">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Those who wait for the reader, what came in, and those the reader waits for. A part shows once the one above it is there, so none moves. */
export function InboxDesk({ askers, arriving, changed, openId, viewerId, requests, news, waitingOn, onPick, onPickUpload, onSeenAll }: InboxDeskProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const newsLoading = news.loading || arriving === null
  const quiet = !newsLoading && !news.error && changed.length === 0 && arriving.length === 0
  const requestsFailed = !requests.loading && requests.error
  const newsFailed = !newsLoading && news.error
  const waitingFailed = !waitingOn.loading && waitingOn.failed && waitingOn.waiting.length === 0
  const failed = requestsFailed || newsFailed || waitingFailed
  const retry = (): Promise<unknown> =>
    Promise.all([requestsFailed && requests.refresh(), newsFailed && news.refresh(), waitingFailed && waitingOn.refresh()])
  return (
    <div className="arrives flex flex-col gap-9">
      {failed && <LoadError title={t('inbox.errors.loadFailed')} onRetry={retry} />}
      {requests.loading ? (
        <InboxQueueSkeleton />
      ) : requestsFailed ? null : (
        <div>
          <InboxAskers askers={askers} viewerId={viewerId} openId={openId} onPick={onPick} />
          {askers.length === 0 ? (
            <p className="arrives text-muted-foreground text-pretty" data-testid="inbox-nobody-waits">
              {t('inbox.askers.nobody')}
            </p>
          ) : (
            <InboxMore list={requests} />
          )}
        </div>
      )}
      {!requests.loading && !(newsFailed && !arriving?.length && changed.length === 0) && (
        <Part
          id="inbox-changed"
          title={t('inbox.news.title')}
          action={
            changed.length > 0 && (
              <Button variant="ghost" size="sm" className="text-muted-foreground -me-2.5" onClick={onSeenAll} data-testid="inbox-news-finish" data-attr="inbox-news-finish">
                {t('inbox.news.seenAll')}
              </Button>
            )
          }
        >
          {newsLoading ? <InboxQueueSkeleton /> : <InboxNews arriving={arriving} blocks={changed} openId={openId} onPick={onPick} onPickUpload={onPickUpload} />}
          {quiet && <p className="arrives text-muted-foreground">{t('inbox.news.empty')}</p>}
          <InboxMore list={news} />
        </Part>
      )}
      {!requests.loading && !newsLoading && waitingOn.waiting.length > 0 && (
        <Part id="inbox-waiting" title={t('inbox.waitingOn.title')}>
          <InboxWaitingOn {...waitingOn} />
        </Part>
      )}
    </div>
  )
}
