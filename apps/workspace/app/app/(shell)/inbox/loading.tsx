import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { InboxQueueSkeleton } from '@/features/collaboration/components/InboxSkeleton'
import { getTranslations } from '@/i18n/server'
import { commonCopy } from '@/i18n/namespaces/common'

export default async function InboxLoading(): Promise<JSX.Element> {
  const t = await getTranslations(commonCopy)
  return (
    <div className="grid h-full min-h-0 w-full lg:grid-cols-[27rem_minmax(0,1fr)]" aria-busy="true">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <div className="min-w-0 px-5 pt-6 md:px-8 md:pt-10">
        <div className="space-y-2 pb-8">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-5 w-64 max-w-full" />
        </div>
        <InboxQueueSkeleton />
      </div>
    </div>
  )
}
