'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ArrowUpRight, History, Loader2 } from 'lucide-react'

import type { UploadHistoryEntry } from '@/adapters/api/upload-batches-client'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Item, ItemContent, ItemList, ItemTitle } from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { uploadBatchesCopy } from '@/i18n/namespaces/upload-batches'
import { formatAbsoluteTime } from '@/lib/format'
import { useProjectUploads, type FirstUploads } from '../hooks/use-project-uploads'
import { tallyHistoryEntry, visibleTally } from '../lib/upload-summary'
import { TallyPill, useTallyLabel } from './upload-atoms'

function UploadHistoryRow({ entry, own }: { entry: UploadHistoryEntry; own: boolean }): JSX.Element {
  const t = useTranslations(uploadBatchesCopy)
  const { locale } = useLocale()
  const tallyLabel = useTallyLabel()
  const pills = visibleTally(tallyHistoryEntry(entry))

  return (
    <Item as="li" className="items-start hover:bg-transparent" data-testid={`upload-history-row-${entry.id}`}>
      <ItemContent className="flex flex-col gap-2">
        {/* The summary link sits on the title's own line, to its right. It used
            to be a flex sibling of the content, and on a phone it took a third
            of the row and squeezed the pills into a one-column stack six rows
            tall; here the pills get the card's whole width and wrap. */}
        <div className="flex min-w-0 items-start justify-between gap-3">
          <ItemTitle className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-1.5 self-center font-normal whitespace-normal">
            <TimeAgo date={entry.createdAt} locale={locale} className="text-foreground font-medium" />
            <span aria-hidden>·</span>
            <span>{t('history.files', { count: entry.expectedCount })}</span>
            {(own || entry.createdByName) && (
              <>
                <span aria-hidden>·</span>
                <span>{own ? t('history.you') : entry.createdByName}</span>
              </>
            )}
          </ItemTitle>
          {own && (
            <Button asChild variant="ghost" size="sm" className="-my-1 -mr-2 shrink-0">
              <Link
                href={`/app/uploads/${encodeURIComponent(entry.id)}`}
                aria-label={t('history.openLabel', { date: formatAbsoluteTime(entry.createdAt, locale) })}
                data-testid={`upload-history-open-${entry.id}`}
              >
                {t('history.open')}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            </Button>
          )}
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label={t('history.countsLabel')}>
          {pills.map(({ key, count }) => (
            <li key={key}>
              <TallyPill tally={key} count={count} label={tallyLabel(key)} />
            </li>
          ))}
        </ul>
      </ItemContent>
    </Item>
  )
}

export function UploadHistoryList({
  uploads,
  currentUserId,
}: {
  uploads: UploadHistoryEntry[]
  currentUserId: string | null
}): JSX.Element {
  const t = useTranslations(uploadBatchesCopy)
  if (uploads.length === 0) {
    return (
      <EmptyState
        icon={History}
        variant="bare"
        size="sm"
        title={t('history.empty.title')}
        description={t('history.empty.description')}
        data-testid="upload-history-empty"
      />
    )
  }
  return (
    <ItemList as="ul" data-testid="upload-history">
      {uploads.map((entry) => (
        <UploadHistoryRow key={entry.id} entry={entry} own={currentUserId !== null && entry.createdBy === currentUserId} />
      ))}
    </ItemList>
  )
}

export function UploadHistory({
  projectId,
  currentUserId,
  first,
}: {
  projectId: string
  currentUserId: string | null
  first?: FirstUploads
}): JSX.Element {
  const t = useTranslations(uploadBatchesCopy)
  const tCommon = useTranslations(commonCopy)
  const { state, retry, loadMore } = useProjectUploads(projectId, first)

  if (state.status === 'loading') {
    return (
      <div className="space-y-2" aria-busy="true" data-testid="upload-history-loading">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-[4.5rem]" />
        ))}
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <Alert variant="destructive" data-testid="upload-history-error">
        <AlertDescription className="flex flex-col items-start gap-3">
          {t('history.error')}
          <Button variant="secondary" size="sm" onClick={retry}>
            {tCommon('actions.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  const hasMore = state.nextCursor !== null
  return (
    <div className="space-y-3">
      {/* A first page whose uploads all went where the reader cannot look is not „no uploads yet". */}
      {(state.uploads.length > 0 || !hasMore) && (
        <UploadHistoryList uploads={state.uploads} currentUserId={currentUserId} />
      )}
      {hasMore && (
        <div className="flex flex-col items-start gap-2">
          {state.more === 'error' && (
            <p className="text-error text-sm" data-testid="upload-history-more-error">
              {t('history.moreError')}
            </p>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={loadMore}
            disabled={state.more === 'loading'}
            aria-busy={state.more === 'loading'}
            data-testid="upload-history-more"
          >
            {state.more === 'loading' && <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />}
            {t('history.more')}
          </Button>
        </div>
      )}
    </div>
  )
}
