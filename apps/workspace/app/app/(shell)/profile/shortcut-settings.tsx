'use client'

import { Keyboard } from 'lucide-react'

import { PreferenceSwitchCard } from '@/components/settings/preference-switch-card'
import { useShortcutsPreference } from '@/hooks/use-shortcuts-preference'
import { useTranslations } from '@/i18n'
import { shortcutsCopy } from '@/i18n/namespaces/shortcuts'

export function ShortcutSettings() {
  const t = useTranslations(shortcutsCopy, 'preference')
  const { enabled, setEnabled } = useShortcutsPreference()

  return (
    <PreferenceSwitchCard
      icon={Keyboard}
      id="keyboard-shortcuts-toggle"
      title={t('title')}
      description={t('description')}
      label={t('label')}
      hint={t('hint')}
      checked={enabled}
      onChange={setEnabled}
    />
  )
}
