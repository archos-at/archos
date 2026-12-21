'use client'

import { Toggle } from '@/components/ui/toggle'

export function FilterChip({
  label,
  active,
  onClick,
  'data-testid': testId,
}: {
  label: string
  active: boolean
  onClick: () => void
  'data-testid'?: string
}) {
  return (
    <Toggle
      pressed={active}
      aria-pressed={active}
      onPressedChange={() => onClick()}
      variant="inverted"
      size="default"
      className="shrink-0"
      data-testid={testId}
    >
      {label}
    </Toggle>
  )
}
