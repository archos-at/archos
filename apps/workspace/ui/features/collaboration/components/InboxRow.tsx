'use client'

import type { JSX, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface InboxRowProps {
  testId: string
  itemId: string
  current: boolean
  unread?: boolean
  title: string
  under?: ReactNode
  aside?: ReactNode
  onPick: () => void
}

/** One line of the inbox: what it is about, where, and nothing to press but itself. */
export function InboxRow({ testId, itemId, current, unread = false, title, under, aside, onPick }: InboxRowProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={current ? 'true' : undefined}
      data-testid={testId}
      data-item-id={itemId}
      className={cn(
        'flex w-full min-w-0 items-start gap-3 rounded-control px-3 py-2 text-left transition-colors duration-snap motion-reduce:transition-none',
        'focus-visible:ring-2 focus-visible:ring-ring/50',
        current ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-hover'
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('line-clamp-2 text-pretty leading-snug [overflow-wrap:anywhere]', unread && 'font-medium')} data-testid="inbox-row-title">
          {title}
        </span>
        {(under || aside) && (
          <span className={cn('flex min-w-0 items-baseline gap-3 text-sm leading-5', current ? 'opacity-70' : 'text-muted-foreground')}>
            <span className="min-w-0 flex-1 truncate">{under}</span>
            {aside && <span className="shrink-0 tabular-nums">{aside}</span>}
          </span>
        )}
      </span>
    </button>
  )
}
