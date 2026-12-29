'use client'

import { useState, type JSX, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

export function ResultsStatus({ children, busy }: { children: ReactNode; busy: boolean }): JSX.Element {
  return (
    <p className="flex min-h-5 items-center gap-2 text-xs tabular-nums text-muted-foreground" role="status" aria-live="polite" data-testid="search-status">
      {busy ? <Spinner size="xs" aria-hidden /> : null}
      {/* One run of text: the status and the key hint wrap as a sentence, not as two columns. */}
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export function SearchNote({ children, icon: Icon, testId, action }: { children: ReactNode; icon: LucideIcon; testId?: string; action?: ReactNode }): JSX.Element {
  return (
    <div className={cn('flex gap-1.5 text-pretty text-xs text-muted-foreground', action ? 'items-center' : 'items-start')} data-testid={testId}>
      <Icon className={cn('size-3.5 shrink-0', !action && 'mt-px')} aria-hidden />
      <span>{children}</span>
      {action}
    </div>
  )
}

export function EmptyActions({ children }: { children: ReactNode }): JSX.Element {
  return <div className="flex flex-wrap items-center justify-center gap-2">{children}</div>
}

export function KindCount({ children }: { children: string | number }): JSX.Element {
  return (
    <span className="ml-1 tabular-nums text-muted-foreground">
      {children}
    </span>
  )
}

export function ResultsSkeleton({ rows = 6, headed = false }: { rows?: number; headed?: boolean }): JSX.Element {
  return (
    <div className="flex flex-col" data-testid="search-skeleton" aria-hidden>
      {headed ? (
        <div className="flex h-[1.375rem] items-start pt-0.5">
          <Skeleton className="h-3 w-24" />
        </div>
      ) : null}
      <div className="flex flex-col divide-y divide-border/70 border-y border-border/70">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-start gap-3 px-2 py-2.5">
            <Skeleton className="mt-0.5 size-4" />
            <div className="flex flex-1 flex-col gap-0.5">
              <div className="flex h-5 items-center">
                <Skeleton className="h-3.5 w-2/5" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton className="h-3 w-3/5" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Whether the reader has switched the view since the page opened, which its first results do not fade in for. */
export function useSwitchedView(view: string): boolean {
  const [shown, setShown] = useState({ view, switched: false })
  if (shown.view !== view) setShown({ view, switched: true })
  return shown.switched
}

/** The view or kind the results on screen were asked for: a new choice counts once its answer is there. */
export function useAnsweredChoice(answer: unknown, choice: string): string {
  const [answered, setAnswered] = useState({ answer, choice })
  if (answered.answer !== answer) setAnswered({ answer, choice })
  return answered.answer === answer ? answered.choice : choice
}

export function ResultsBody({ switched, stale, children }: { switched: boolean; stale: boolean; children: ReactNode }): JSX.Element {
  return (
    <div
      className={cn(
        switched ? 'animate-arrive motion-reduce:animate-none' : 'arrives',
        'flex min-w-0 flex-col gap-6 transition-opacity duration-quick motion-reduce:transition-none',
        stale && 'opacity-60',
      )}
      aria-busy={stale || undefined}
      data-testid="search-results"
    >
      {children}
    </div>
  )
}
