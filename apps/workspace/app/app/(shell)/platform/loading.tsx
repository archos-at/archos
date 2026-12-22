import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { getTranslations } from '@/i18n/server'
import { platformCopy } from '@/i18n/namespaces/platform'

export default async function PlatformLoading(): Promise<JSX.Element> {
  const t = await getTranslations(platformCopy)
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <div className="space-y-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-64 w-full rounded-lg" />
    </div>
  )
}
