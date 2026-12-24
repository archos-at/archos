'use client'

import { CheckSquare } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export function usePhoneRootTools({ active, onStartSelection }: { active: boolean; onStartSelection?: () => void }): ActionMenuEntry[] {
  const t = useTranslations(filesCopy)
  if (!active || !onStartSelection) return []
  return [{ type: 'item', id: 'select', label: t('selection.start'), icon: CheckSquare, onSelect: onStartSelection, testId: 'selection-start' }]
}
