'use client'

import type { JSX, SyntheticEvent } from 'react'
import { Checkbox } from '@/components/ui/checkbox'

const keepFromRow = (event: SyntheticEvent): void => event.stopPropagation()

/** The mark of a list row while picking: it stands in the row's ⋯, as a tile's does, so no column comes and moves the names. */
export function RowCheck({
  checked,
  onToggle,
  label,
  testId,
}: {
  checked: boolean
  onToggle: () => void
  label: string
  testId: string
}): JSX.Element {
  return (
    <span className="inline-flex size-8 items-center justify-center align-middle pointer-coarse:size-11">
      <Checkbox
        className="pointer-fine:relative pointer-fine:after:absolute pointer-fine:after:-inset-2"
        checked={checked}
        onCheckedChange={onToggle}
        onClick={keepFromRow}
        aria-label={label}
        data-testid={testId}
      />
    </span>
  )
}
