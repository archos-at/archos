'use client'

import { Check, CheckSquare } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export function usePhoneRootTools({
  active,
  selecting,
  onToggleSelection,
}: {
  active: boolean
  selecting: boolean
  onToggleSelection?: () => void
}): ActionMenuEntry[] {
  const t = useTranslations(filesCopy)
  if (!active || !onToggleSelection) return []
  return [
    {
      type: 'item',
      id: 'select',
      label: t(selecting ? 'selection.done' : 'selection.start'),
      icon: selecting ? Check : CheckSquare,
      onSelect: onToggleSelection,
      testId: 'selection-start',
    },
  ]
}
