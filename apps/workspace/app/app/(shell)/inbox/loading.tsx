import type { JSX } from 'react'
import { ShellContent } from '@/components/shell'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { InboxQueueSkeleton } from '@/features/collaboration/components/InboxSkeleton'
import { getTranslations } from '@/i18n/server'
import { commonCopy } from '@/i18n/namespaces/common'

export default async function InboxLoading(): Promise<JSX.Element> {
  const t = await getTranslations(commonCopy)
  return (
    <ShellContent width="page" fill aria-busy="true">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <Skeleton className="mb-1 h-4 w-28 max-md:hidden" />
      <div className="mb-6 space-y-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="mb-4 h-8 w-72 max-w-full rounded-control" />
      <div className="max-w-md">
        <InboxQueueSkeleton />
      </div>
    </ShellContent>
  )
}
