import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { getTranslations } from '@/i18n/server'
import { projectsCopy } from '@/i18n/namespaces/projects'

export default async function ProjectSectionLoading(): Promise<JSX.Element> {
  const t = await getTranslations(projectsCopy)
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-10" aria-busy="true">
      <PageLoadingStatus>{t('section.loading')}</PageLoadingStatus>
      <div className="space-y-2">
        <Skeleton className="h-7 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="mt-8 space-y-4">
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
      </div>
    </div>
  )
}
