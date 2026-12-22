import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { Skeleton } from '@/components/ui/skeleton'
import { getTranslations } from '@/i18n/server'
import { settingsCopy } from '@/i18n/namespaces/settings'

export default async function SettingsSectionLoading(): Promise<JSX.Element> {
  const t = await getTranslations(settingsCopy)
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-28 rounded-xl" />
    </div>
  )
}
