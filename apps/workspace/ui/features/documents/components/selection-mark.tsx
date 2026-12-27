'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export function SelectionMark({
  checked,
  testId = 'file-card-check',
  className = 'right-3.5 top-3.5',
}: {
  checked: boolean
  testId?: string
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-[1] flex size-5 items-center justify-center rounded-inline border transition-colors duration-quick ease-out motion-reduce:transition-none',
        className,
        checked ? 'border-primary bg-primary text-primary-foreground' : 'border-(--ds-line-strong) bg-background'
      )}
      data-testid={testId}
      data-checked={checked ? '' : undefined}
    >
      {checked && <Check className="size-3.5" strokeWidth={3} />}
    </span>
  )
}
