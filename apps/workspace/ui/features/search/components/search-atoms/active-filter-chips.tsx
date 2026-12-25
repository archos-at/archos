'use client'

import type { JSX, ReactNode, Ref } from 'react'
import { X } from 'lucide-react'

import { Chip, ChipLabel } from '@/components/ui/chip'

export function ActiveFilters({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="search-active-filters">
      {children}
    </div>
  )
}

export function RemovableChip({ ref, label, removeLabel, onRemove }: { ref?: Ref<HTMLSpanElement>; label: string; removeLabel: string; onRemove: () => void }): JSX.Element {
  return (
    <Chip ref={ref} asChild variant="secondary" interactive size="md">
      <button type="button" onClick={onRemove} aria-label={removeLabel} title={label} data-attr="search-filter-remove">
        <ChipLabel>{label}</ChipLabel>
        <X aria-hidden />
      </button>
    </Chip>
  )
}
