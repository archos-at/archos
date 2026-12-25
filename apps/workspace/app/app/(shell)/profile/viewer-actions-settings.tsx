'use client'

import { type FC } from 'react'
import { PanelRight } from 'lucide-react'

import { PreferenceSwitchCard } from '@/components/settings/preference-switch-card'
import { useTranslations } from '@/i18n'
import { profileCopy } from '@/i18n/namespaces/profile'
import { setViewerActionsAuto, useViewerActionsAuto } from '@/features/chat/lib/viewer-actions'

export const ViewerActionsSettings: FC = () => {
  const t = useTranslations(profileCopy, 'viewerActions')
  const auto = useViewerActionsAuto()
  return (
    <PreferenceSwitchCard
      icon={PanelRight}
      id="viewer-actions-toggle"
      title={t('title')}
      description={t('description')}
      label={t('label')}
      hint={t('hint')}
      checked={auto}
      onChange={setViewerActionsAuto}
    />
  )
}
