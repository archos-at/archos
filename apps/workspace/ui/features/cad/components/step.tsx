import type { JSX, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One thing to do, in the order it is done. */
export const Step = ({ number, now = false, children }: { number: number; now?: boolean; children: ReactNode }): JSX.Element => (
  <li className="flex gap-3 text-sm text-pretty" aria-current={now ? 'step' : undefined}>
    <span
      className={cn(
        'text-meta flex size-6 shrink-0 items-center justify-center rounded-full font-medium tabular-nums',
        now ? 'bg-foreground text-background' : 'bg-desk'
      )}
      aria-hidden
    >
      {number}
    </span>
    <div className="min-w-0 flex-1 pt-0.5">{children}</div>
  </li>
)
