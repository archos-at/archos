'use client'

import type { FC } from 'react'
import { ChevronsUpDown, ChevronUp } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { TableHead } from '@/components/ui/table'
import { cn } from '@/lib/utils'

export type SortDirection = 'asc' | 'desc'

export const SortableHead: FC<{
  label: string
  ariaLabel: string
  active: boolean
  direction: SortDirection
  onSort: () => void
  className?: string
}> = ({ label, ariaLabel, active, direction, onSort, className }) => {
  const Icon = active ? ChevronUp : ChevronsUpDown
  return (
    <TableHead
      className={className}
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={onSort}
        aria-label={ariaLabel}
        className={cn(
          'hover:text-foreground focus-visible:ring-ring/60 touch-target inline-flex items-center gap-1 text-balance rounded-control focus-visible:ring-2',
          active && 'text-foreground'
        )}
      >
        {label}
        <GlyphSwap name={active ? 'sorted' : 'sortable'}>
          <Icon
            className={cn(
              'size-3 transition-transform duration-quick ease-out motion-reduce:transition-none',
              active ? direction === 'desc' && 'rotate-180' : 'opacity-50'
            )}
            aria-hidden
          />
        </GlyphSwap>
      </button>
    </TableHead>
  )
}
