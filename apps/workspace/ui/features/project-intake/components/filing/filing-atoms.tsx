'use client'

import type { ComponentProps, JSX, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { StepHeading } from '../setup-frame'

export function FilingCard({ className, ...rest }: ComponentProps<'section'>): JSX.Element {
  return <section className={cn('bg-card min-w-0 rounded-surface shadow-xs', className)} {...rest} />
}

export function FilingHead({ title, children }: { title: string; children?: ReactNode }): JSX.Element {
  return (
    <header>
      <StepHeading title={title}>{children}</StepHeading>
    </header>
  )
}

export function SummaryBlock({
  icon,
  title,
  body,
  action,
  testId,
}: {
  icon?: ReactNode
  title: ReactNode
  body?: ReactNode
  action?: ReactNode
  testId?: string
}): JSX.Element {
  return (
    <div className="border-border/60 flex gap-3.5 border-t px-5 py-[18px] first:border-t-0" data-testid={testId}>
      {icon && <span className="mt-0.5 flex shrink-0 [&>svg]:size-[18px]">{icon}</span>}
      <div className="min-w-0 space-y-0.5">
        <p className="text-[15px] font-medium">{title}</p>
        {body && <p className="text-muted-foreground text-pretty text-sm">{body}</p>}
        {action && <div className="pt-1.5 text-sm">{action}</div>}
      </div>
    </div>
  )
}
