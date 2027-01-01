'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { ShelfHeadSkeleton } from '../shelf-head-skeleton'
import { ShelfListingSkeleton } from '../shelf-listing-skeleton'

export default function OfficeLibraryLoading(): JSX.Element {
  const t = useTranslations(commonCopy)
  return (
    <div className="@container/section flex h-full min-h-0 flex-col" aria-busy="true">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <ShelfHeadSkeleton />
      <ShelfListingSkeleton />
    </div>
  )
}
