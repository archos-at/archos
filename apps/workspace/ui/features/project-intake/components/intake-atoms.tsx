import type { JSX, ReactNode } from 'react'
import { CountPill } from '@/components/ui/count-pill'

export function IntakeSection({
  label,
  count,
  description,
  action,
  children,
  testId,
}: {
  label: string
  count?: number
  description?: string
  action?: ReactNode
  children: ReactNode
  testId?: string
}): JSX.Element {
  return (
    <section aria-label={label} className="space-y-3" data-testid={testId}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-medium">{label}</h2>
            {count !== undefined && <CountPill count={count} />}
          </div>
          {description && <p className="text-muted-foreground max-w-prose text-sm">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  )
}
