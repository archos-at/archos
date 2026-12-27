'use client'

import type { JSX } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import type { CadChangeRow } from '@/lib/cad/wire'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { canTakeOut, tickedOf, type Ticked } from '../lib/change-decision'

const CHECKED: Record<Ticked, boolean | 'indeterminate'> = {
  all: true,
  some: 'indeterminate',
  none: false,
}

/** Takes elements out of a change, or in again. */
export function Tick({
  rows,
  selection,
  label,
  className,
  tabIndex,
}: {
  rows: readonly CadChangeRow[]
  selection: ChangeSelection
  label: string
  className?: string
  tabIndex?: number
}): JSX.Element | null {
  if (!rows.some(canTakeOut)) return null
  const ticked = tickedOf(rows, selection.without)
  return (
    <Checkbox
      checked={CHECKED[ticked]}
      onCheckedChange={() => selection.set(rows, ticked !== 'all')}
      aria-label={label}
      className={className}
      tabIndex={tabIndex}
      data-attr="cad-change-take"
    />
  )
}
