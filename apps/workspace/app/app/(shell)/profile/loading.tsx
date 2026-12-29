import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { ShellContent } from '@/components/shell'
import { getTranslations } from '@/i18n/server'
import { profileCopy } from '@/i18n/namespaces/profile'

export default async function ProfileLoading(): Promise<JSX.Element> {
  const t = await getTranslations(profileCopy)
  return (
    <ShellContent data-titled-above="" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>

      <Skeleton className="mb-1 h-4 w-28 max-md:hidden" />

      <div className="mb-6 space-y-1 max-md:hidden">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>

      <div className="flex flex-col gap-6">
        <Skeleton className="h-60 w-full rounded-surface" />
        <Skeleton className="h-24 w-full rounded-surface" />
        <Skeleton className="h-24 w-full rounded-surface" />
      </div>
    </ShellContent>
  )
}
