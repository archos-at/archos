'use client'

import type { JSX, Ref } from 'react'
import Link from 'next/link'
import { CalendarPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE, formatAbsoluteTime, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { chatlessRunProblem } from '../lib/run-problem'
import { taskThreadHref, type TaskRunView } from '../lib/task-view'
import { RunState } from './run-state'

const ABSOLUTE_AFTER_MS = 24 * 60 * 60 * 1000

export function cardTimeLabel(iso: string, locale: string, now: number = Date.now()): string {
  const at = new Date(iso).getTime()
  if (Number.isNaN(at) || now - at <= ABSOLUTE_AFTER_MS) return formatRelativeTime(iso, locale, now)
  return formatAbsoluteTime(iso, locale, OFFICE_TIME_ZONE)
}

export interface TaskRunRowProps {
  projectId: string
  task: TaskRunView
  onSaveAsTask?: (task: TaskRunView) => void
}

export function TaskRunRow({ ref, projectId, task, onSaveAsTask }: TaskRunRowProps & { ref?: Ref<HTMLLIElement> }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const when = cardTimeLabel(task.createdAt, locale)
  const meta = task.requesterName ? t('meta.byOn', { name: task.requesterName, when }) : t('meta.on', { when })
  const chatHref = taskThreadHref(projectId, task)
  const problem = chatlessRunProblem(task)

  return (
    <li
      ref={ref}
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
        {/* Server and browser read the clock moments apart: hydration keeps the server's words instead of rewriting them. */}
        <span className="text-meta text-muted-foreground truncate" suppressHydrationWarning>{meta}</span>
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
      <RunState run={task} testId="task-row-state" className="shrink-0" />
    </li>
  )
}
