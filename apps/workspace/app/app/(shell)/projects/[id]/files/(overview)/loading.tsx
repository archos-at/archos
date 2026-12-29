import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { getTranslations } from '@/i18n/server'
import { commonCopy } from '@/i18n/namespaces/common'
import { AblagePlaceSkeleton } from '../../section-loading'

// Keyed per place under the head the project's layout keeps: a switch answers at once in the content alone.
export default async function AblagePlaceLoading(): Promise<JSX.Element> {
  const t = await getTranslations(commonCopy)
  return (
    <div aria-busy="true" data-testid="ablage-place-loading">
      <PageLoadingStatus>{t('states.loading')}</PageLoadingStatus>
      <AblagePlaceSkeleton />
    </div>
  )
}
