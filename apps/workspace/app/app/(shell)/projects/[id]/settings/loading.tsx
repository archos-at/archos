'use client'

import type { JSX } from 'react'
import { PageLoadingStatus } from '@/components/ui/page-loading-status'
import { useTranslations } from '@/i18n'
import { settingsCopy } from '@/i18n/namespaces/settings'
import { SettingsCardsSkeleton } from '../section-loading'

export default function SettingsSectionLoading(): JSX.Element {
  const t = useTranslations(settingsCopy)
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <PageLoadingStatus>{t('loading')}</PageLoadingStatus>
      <SettingsCardsSkeleton />
    </div>
  )
}
