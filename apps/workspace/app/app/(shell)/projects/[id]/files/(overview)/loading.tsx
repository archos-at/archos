'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { AblagePlaceSkeleton } from '../../section-loading'

// Keyed per place under the head the project's layout keeps: a switch answers at once in the content alone.
export default function AblagePlaceLoading(): JSX.Element {
  const t = useTranslations(commonCopy)
  return (
    <div aria-busy="true" data-testid="ablage-place-loading">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <AblagePlaceSkeleton />
    </div>
  )
}
