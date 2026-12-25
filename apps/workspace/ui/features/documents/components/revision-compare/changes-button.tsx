'use client'

import type { JSX } from 'react'
import { ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

export function ChangesButton({
  label,
  count,
  busy,
  open,
  onOpen,
  className,
}: {
  label: string
  count: number
  busy: boolean
  open: boolean
  onOpen: () => void
  className?: string
}): JSX.Element {
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-haspopup="dialog"
      aria-expanded={open}
      data-testid="compare-changes-open"
      onClick={onOpen}
      className={cn('shrink-0 gap-1.5 pointer-coarse:h-11', className)}
    >
      {busy ? <Spinner size="xs" aria-hidden /> : <ListChecks aria-hidden />}
      {label}
      {count > 0 && (
        <span className="bg-foreground text-background rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums">
          {count}
        </span>
      )}
    </Button>
  )
}
