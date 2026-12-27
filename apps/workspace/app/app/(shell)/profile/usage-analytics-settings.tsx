'use client'

import { type FC, useCallback, useEffect, useState } from 'react'
import { ChartNoAxesColumn } from 'lucide-react'

import { PreferenceSwitchCard } from '@/components/settings/preference-switch-card'
import { useTranslations } from '@/i18n'
import { profileCopy } from '@/i18n/namespaces/profile'
import { isPosthogOptedOut, optInPosthog, optOutPosthog } from '@/lib/analytics/posthog'

interface UsageAnalyticsSettingsProps {
  available: boolean
}

export const UsageAnalyticsSettings: FC<UsageAnalyticsSettingsProps> = ({ available }) => {
  const t = useTranslations(profileCopy, 'usageAnalytics')
  const [enabled, setEnabled] = useState(true)

  useEffect(() => {
    setEnabled(!isPosthogOptedOut())
  }, [])

  const handleChange = useCallback((next: boolean) => {
    if (next) optInPosthog()
    else optOutPosthog()
    setEnabled(next)
  }, [])

  if (!available) return null

  return (
    <PreferenceSwitchCard
      icon={ChartNoAxesColumn}
      id="usage-analytics-toggle"
      title={t('title')}
      description={t('description')}
      label={t('label')}
      hint={t('hint')}
      checked={enabled}
      onChange={handleChange}
    />
  )
}
