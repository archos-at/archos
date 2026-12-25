import type { JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { UseInboxListResult } from '../hooks/use-inbox'

export function InboxMore({ list }: { list: Pick<UseInboxListResult, 'hasMore' | 'loadingMore' | 'loadMoreFailed' | 'loadMore'> }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  if (!list.hasMore) return null
  return (
    <div className="flex flex-col items-start gap-1 pt-2">
      <Button variant="link" size="sm" className="text-muted-foreground px-0" disabled={list.loadingMore} onClick={list.loadMore} data-testid="inbox-load-more" data-attr="inbox-load-more">
        {list.loadingMore ? t('inbox.loadingMore') : t('inbox.loadMore')}
      </Button>
      <Arrival>
        {list.loadMoreFailed && (
          <p role="alert" className="text-error text-sm">
            {t('inbox.loadMoreFailed')}
          </p>
        )}
      </Arrival>
    </div>
  )
}
