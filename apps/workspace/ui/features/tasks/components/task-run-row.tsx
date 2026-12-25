'use client'

import type { JSX } from 'react'
import { CircleDashed } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE, formatAbsoluteTime, formatRelativeTime } from '@/lib/format'
import { useHydrated } from '@/hooks/use-hydrated'
import type { TaskRunView } from '../lib/task-view'
import { RunState } from './run-state'

const ABSOLUTE_AFTER_MS = 24 * 60 * 60 * 1000

export function cardTimeLabel(iso: string, locale: string, now: number = Date.now()): string {
  const at = new Date(iso).getTime()
  if (Number.isNaN(at) || now - at <= ABSOLUTE_AFTER_MS) return formatRelativeTime(iso, locale, now)
  return formatAbsoluteTime(iso, locale, OFFICE_TIME_ZONE)
}

export function TaskRunRow({ task, onSelect }: { task: TaskRunView; onSelect: (task: TaskRunView) => void }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const hydrated = useHydrated()
  const when = hydrated ? cardTimeLabel(task.createdAt, locale) : formatAbsoluteTime(task.createdAt, locale, OFFICE_TIME_ZONE)
  const meta = task.requesterName ? t('meta.byOn', { name: task.requesterName, when }) : t('meta.on', { when })

  return (
    <li className="border-hairline border-b last:border-b-0">
      <button
        type="button"
        onClick={() => onSelect(task)}
        aria-label={t('card.openAria', { title: task.title })}
        className="hover:bg-hover flex h-14 w-full items-center gap-4 px-3 text-left transition-colors duration-snap ease-out"
        data-testid="task-row"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-name truncate">{task.title}</span>
          <span className="text-meta text-muted-foreground truncate">{meta}</span>
        </span>
        <RowState task={task} />
      </button>
    </li>
  )
}

function RowState({ task }: { task: TaskRunView }): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  if (task.status !== 'succeeded') return <RunState status={task.status} testId="task-row-state" className="shrink-0" />
  if (task.review !== null) return null
  return (
    <span className="text-meta text-muted-foreground inline-flex shrink-0 items-center gap-1" data-testid="task-row-state">
      <CircleDashed className="size-3.5" aria-hidden />
      {t('card.unreviewed')}
    </span>
  )
}
