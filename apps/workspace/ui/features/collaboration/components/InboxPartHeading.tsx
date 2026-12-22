import type { JSX, ReactNode } from 'react'

export function InboxPartHeading({ id, title, count = 0, action }: { id: string; title: string; count?: number; action?: ReactNode }): JSX.Element {
  return (
    <div className="flex min-h-8 items-center gap-2">
      <h2 id={id} className="text-foreground text-section">
        {title}
      </h2>
      {count > 0 && <span className="text-muted-foreground text-sm tabular-nums">{count}</span>}
      {action && <span className="ms-auto">{action}</span>}
    </div>
  )
}
