import type { JSX, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One thing to do, in the order it is done. */
export const Step = ({ number, title, now = false, children }: { number: number; title: string; now?: boolean; children?: ReactNode }): JSX.Element => (
  <li className="flex gap-3 text-sm text-pretty" aria-current={now ? 'step' : undefined}>
    <span
      className={cn('text-meta flex size-6 shrink-0 items-center justify-center rounded-full font-medium tabular-nums', now ? 'bg-foreground text-background' : 'bg-desk')}
      aria-hidden
    >
      {number}
    </span>
    <div className="flex min-w-0 flex-1 flex-col gap-3 pt-0.5">
      <p className="font-medium">{title}</p>
      {children}
    </div>
  </li>
)
