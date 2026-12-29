import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { HelpSkeleton } from '@/features/help'
import { getTranslations } from '@/i18n/server'
import { helpCopy } from '@/i18n/namespaces/help'

export default async function HelpLoading(): Promise<JSX.Element> {
  const t = await getTranslations(helpCopy)
  return (
    <HelpSkeleton>
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
    </HelpSkeleton>
  )
}
