import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { getTranslations } from '@/i18n/server'
import { commonCopy } from '@/i18n/namespaces/common'
import { ShelfHeadSkeleton } from '../shelf-head-skeleton'
import { ShelfListingSkeleton } from '../shelf-listing-skeleton'

export default async function OfficeLibraryLoading(): Promise<JSX.Element> {
  const t = await getTranslations(commonCopy)
  return (
    <div className="@container/section flex h-full min-h-0 flex-col" aria-busy="true">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <ShelfHeadSkeleton />
      <ShelfListingSkeleton />
    </div>
  )
}
