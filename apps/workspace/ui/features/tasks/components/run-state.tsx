'use client'

import type { JSX } from 'react'
import { AlertTriangle, CheckCircle2, CircleSlash, XCircle } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { isBrokenRunStatus } from '@/lib/tasks/run-display'
import { isActiveTaskRunStatus, type TaskRunStatus } from '@/lib/tasks/task-vocabulary'

export function RunState({
  status,
  when,
  className,
  testId,
}: {
  status: TaskRunStatus
  when?: string | null
  className?: string
  testId?: string
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const broken = isBrokenRunStatus(status)
  const active = isActiveTaskRunStatus(status)
  return (
    <span
      className={cn(
        'text-meta inline-flex min-w-0 items-center gap-1',
        broken ? 'text-error' : status === 'skipped' ? 'text-warning' : 'text-muted-foreground',
        className,
      )}
      data-testid={testId}
      data-status={status}
    >
      {active ? (
        <Spinner size="sm" aria-hidden />
      ) : broken ? (
        <XCircle className="size-3.5 shrink-0" aria-hidden />
      ) : status === 'skipped' ? (
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      ) : status === 'interrupted' ? (
        <CircleSlash className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <CheckCircle2 className="text-success size-3.5 shrink-0" aria-hidden />
      )}
      <span className="truncate">
        {t(`status.${status}`)}
        {when && !active ? <span className="text-muted-foreground"> · {when}</span> : null}
      </span>
    </span>
  )
}
