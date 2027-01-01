'use client'

import type { JSX } from 'react'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { TaskRunView } from '@/lib/tasks/task-wire'
import { runOutcome, type RunOutcome } from '../lib/run-outcome'

const DOT: Record<RunOutcome, string | null> = {
  queued: null,
  running: null,
  waiting: 'bg-warning',
  approval: 'bg-warning',
  filed: 'bg-success',
  succeeded: 'bg-muted-foreground',
  rejected: 'bg-muted-foreground',
  interrupted: 'bg-muted-foreground',
  skipped: 'bg-transparent',
  failed: 'bg-danger',
  error: 'bg-danger',
}

type Shown = Pick<TaskRunView, 'status' | 'approval'>

export function RunDot({ run }: { run: Shown }): JSX.Element {
  const dot = DOT[runOutcome(run)]
  return dot === null ? (
    <span key="working" className="flex size-2 shrink-0 items-center justify-center" aria-hidden>
      <Spinner size="sm" className="shrink-0" aria-hidden />
    </span>
  ) : (
    <span key="settled" className={cn('arrives size-2 shrink-0 rounded-full', dot)} aria-hidden data-testid="run-dot" />
  )
}

export function RunState({ run, className, testId }: { run: Shown; className?: string; testId?: string }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const outcome = runOutcome(run)
  return (
    <span
      className={cn('text-meta text-foreground inline-flex min-w-0 items-center gap-2', className)}
      data-testid={testId}
      data-status={run.status}
      data-outcome={outcome}
    >
      <RunDot run={run} />
      <span className="inline-block max-w-full truncate align-bottom">{t(`status.${outcome}`)}</span>
    </span>
  )
}
