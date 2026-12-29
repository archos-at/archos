'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'

export function StackedLabel({
  busy,
  idle,
  working,
  className,
}: {
  busy: boolean
  idle: string
  working: string
  className?: string
}) {
  const [firstBusy] = useState(busy)
  const [changed, setChanged] = useState(false)
  if (busy !== firstBusy && !changed) setChanged(true)
  const lands = changed && 'animate-text-lands'
  return (
    <span className={cn('grid', className)}>
      <span className={cn('col-start-1 row-start-1', busy ? 'invisible' : lands)} aria-hidden={busy}>
        {idle}
      </span>
      <span className={cn('col-start-1 row-start-1', !busy ? 'invisible' : lands)} aria-hidden={!busy}>
        {working}
      </span>
    </span>
  )
}
