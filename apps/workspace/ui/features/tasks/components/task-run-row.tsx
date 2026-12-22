'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { CalendarPlus, CircleDashed, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE, formatAbsoluteTime } from '@/lib/format'
import { useHydrated } from '@/hooks/use-hydrated'
import { cn } from '@/lib/utils'
import { cardTimeLabel } from './task-card'
import { chatlessRunProblem } from '../lib/run-problem'
import { isActiveTask, taskThreadHref, type TaskRunView } from '../lib/task-view'

export interface TaskRunRowProps {
  projectId: string
  task: TaskRunView
  onSaveAsTask?: (task: TaskRunView) => void
}

export function TaskRunRow({ projectId, task, onSaveAsTask }: TaskRunRowProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const hydrated = useHydrated()
  const when = hydrated ? cardTimeLabel(task.createdAt, locale) : formatAbsoluteTime(task.createdAt, locale, OFFICE_TIME_ZONE)
  const meta = task.requesterName ? t('meta.byOn', { name: task.requesterName, when }) : t('meta.on', { when })
  const chatHref = taskThreadHref(projectId, task)
  const problem = chatlessRunProblem(task)

  return (
    <li
      className={cn(
        'border-hairline group relative flex min-h-14 items-center gap-4 border-b px-3 py-2 transition-colors duration-snap ease-out last:border-b-0 motion-reduce:transition-none',
        chatHref && 'hover:bg-hover',
      )}
      data-testid="task-row"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {chatHref ? (
          <Link
            href={chatHref}
            aria-label={t('card.openAria', { title: task.title })}
            className="text-name truncate after:absolute after:inset-0"
            data-testid="task-row-open"
          >
            {task.title}
          </Link>
        ) : (
          <span className="text-name truncate">{task.title}</span>
        )}
        <span className="text-meta text-muted-foreground truncate">{meta}</span>
        {problem && (
          <span className="text-meta text-muted-foreground" data-testid="task-row-problem">{t(problem.copyKey)}</span>
        )}
      </span>
      {onSaveAsTask && task.goal && task.trigger !== 'schedule' && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground relative z-10 size-8 shrink-0 opacity-0 transition-opacity duration-quick ease-out focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100"
          aria-label={t('detail.promoteLabel', { title: task.title })}
          title={t('detail.promote')}
          onClick={() => onSaveAsTask(task)}
          data-testid="task-row-promote"
        >
          <CalendarPlus className="size-4" aria-hidden />
        </Button>
      )}
      <RowState task={task} />
    </li>
  )
}

function RowState({ task }: { task: TaskRunView }): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  if (task.status === 'failed' || task.status === 'error') {
    return (
      <span className="text-meta text-error inline-flex shrink-0 items-center gap-1" data-testid="task-row-state">
        <XCircle className="size-3.5" aria-hidden />
        {t(`status.${task.status}`)}
      </span>
    )
  }
  if (isActiveTask(task)) {
    return (
      <span className="text-meta text-muted-foreground inline-flex shrink-0 items-center gap-1" data-testid="task-row-state">
        <Spinner size="sm" aria-hidden />
        {t(`status.${task.status}`)}
      </span>
    )
  }
  if (task.status === 'succeeded' && task.review === null) {
    return (
      <span className="text-meta text-muted-foreground inline-flex shrink-0 items-center gap-1" data-testid="task-row-state">
        <CircleDashed className="size-3.5" aria-hidden />
        {t('card.unreviewed')}
      </span>
    )
  }
  if (task.status === 'succeeded') return null
  return (
    <span className="text-meta text-muted-foreground shrink-0" data-testid="task-row-state">
      {t(`status.${task.status}`)}
    </span>
  )
}
