'use client'

import type { JSX } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import type { PlanCheckFocus } from '@/lib/plan-checks/wire'
import { FOCUS_CHIPS, chipsOf, focusFromChips } from '../lib/plan-defaults'

/** The focus as chips: "general" or any of the rest, never both. */
export function FocusChips({
  value,
  onChange,
  labelledBy,
  disabled = false,
}: {
  value: readonly PlanCheckFocus[]
  onChange: (focus: PlanCheckFocus[]) => void
  labelledBy: string
  disabled?: boolean
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  return (
    <ToggleGroup
      type="multiple"
      variant="chip"
      value={chipsOf(value)}
      onValueChange={(chips) => onChange(focusFromChips(value, chips))}
      aria-labelledby={labelledBy}
      className="flex flex-wrap justify-start gap-2"
      disabled={disabled}
      data-testid="plan-check-focus"
    >
      {FOCUS_CHIPS.map((chip) => (
        <ToggleGroupItem key={chip} value={chip} data-testid={`plan-check-focus-${chip}`}>
          {t(`focus.${chip}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
