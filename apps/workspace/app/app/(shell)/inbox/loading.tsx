import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { InboxHeadlineSkeleton, InboxQueueSkeleton } from '@/features/collaboration/components/InboxSkeleton'
import { getTranslations } from '@/i18n/server'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'

export default async function InboxLoading(): Promise<JSX.Element> {
  const t = await getTranslations(commonCopy)
  return (
    <div className="grid h-full min-h-0 w-full lg:grid-cols-[27rem_minmax(0,1fr)]" aria-busy="true">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <div className="min-w-0 px-5 pt-6 md:px-8 md:pt-9">
        <div className={cn('flex flex-col gap-1 pb-5', PAGE_TITLE_CLASS)}>
          <InboxHeadlineSkeleton />
          <div className="h-6" />
        </div>
        <InboxQueueSkeleton />
      </div>
    </div>
  )
}
