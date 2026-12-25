'use client'

import { forwardRef, type HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export const ViewerSurface = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function ViewerSurface({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="viewer-surface"
        className={cn('rounded-surface bg-sheet shadow-md', className)}
        {...props}
      />
    )
  }
)
