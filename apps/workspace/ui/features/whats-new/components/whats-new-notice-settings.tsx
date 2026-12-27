'use client'

import { useState, type FC } from 'react'
import { Megaphone } from 'lucide-react'

import { PreferenceSwitchCard } from '@/components/settings/preference-switch-card'
import { useTranslations } from '@/i18n'
import { whatsNewCopy } from '@/i18n/namespaces/whats-new'
import { capturePosthog } from '@/lib/analytics/posthog'
import { putReleaseNoticePreference } from '@/lib/release-notes/client'

export const WhatsNewNoticeSettings: FC<{ initialEnabled: boolean }> = ({ initialEnabled }) => {
  const t = useTranslations(whatsNewCopy, 'settings')
  const [enabled, setEnabled] = useState(initialEnabled)
  const [failed, setFailed] = useState(false)

  const change = async (next: boolean): Promise<void> => {
    setEnabled(next)
    setFailed(false)
    const kept = await putReleaseNoticePreference(next)
    if (!kept) {
      setEnabled(!next)
      setFailed(true)
      return
    }
    capturePosthog(next ? 'whats_new_opted_in' : 'whats_new_opted_out', { surface: 'profile' })
  }

  return (
    <PreferenceSwitchCard
      icon={Megaphone}
      id="whats-new-notice-toggle"
      title={t('title')}
      description={t('description')}
      label={t('label')}
      hint={t('hint')}
      checked={enabled}
      onChange={(next) => void change(next)}
      error={failed ? t('failed') : null}
    />
  )
}
