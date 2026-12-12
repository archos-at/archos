'use client'

import type { JSX, ReactNode } from 'react'
import { History, Pin, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE, formatRelativeTime } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { whenSummary } from '@/features/jobs'
import { newerSinceRun } from '../lib/grounding-diff'
import { orderTasks } from '../lib/task-order'
import { TaskBoardUpcoming } from './task-board-upcoming'

interface TaskBoardColumnProps {
  tasks: readonly TaskView[]
  lastRunOf: (taskId: string) => TaskRunView | null
  loading: boolean
  selectedId: string | null
  canManage: boolean
  onSelect: (task: TaskView) => void
  onRerun: (task: TaskView) => void
  runsSelected: boolean
  onSelectRuns: () => void
}

export function TaskBoardColumn({
  tasks,
  lastRunOf,
  loading,
  selectedId,
  canManage,
  onSelect,
  onRerun,
  runsSelected,
  onSelectRuns,
}: TaskBoardColumnProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { pinned, rest } = orderTasks(tasks)

  const head = (label: ReactNode) => (
    <div className="flex h-8 items-center gap-2 pl-3">
      <p className="text-meta text-muted-foreground flex items-center gap-1.5">{label}</p>
    </div>
  )

  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-3 pt-6" aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="px-3 py-2.5">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="mt-1.5 h-3 w-2/5" />
          </div>
        ))}
      </div>
    )
  }

  if (tasks.length === 0) {
    return (
      <div className="flex flex-col gap-1 px-3 pt-6">
        {head(null)}
        <div className="flex flex-col gap-1 px-3 py-3">
          <p className="text-name">{t('board.empty')}</p>
          <p className="text-meta text-muted-foreground">{t('board.emptyHint')}</p>
        </div>
      </div>
    )
  }

  const row = (task: TaskView) => (
    <TaskBoardRow
      key={task.id}
      task={task}
      lastRun={lastRunOf(task.id)}
      selected={task.id === selectedId}
      canManage={canManage}
      onSelect={onSelect}
      onRerun={onRerun}
    />
  )

  return (
    <nav className="flex flex-col gap-0.5 px-3 pb-6 pt-6" aria-label={t('places.tasks')} data-testid="task-board">
      <TaskBoardUpcoming tasks={tasks} onSelect={onSelect} />
      {head(
        pinned.length > 0 ? (
          <>
            <Pin className="size-3" aria-hidden />
            {t('board.pinned')}
          </>
        ) : (
          t('board.all')
        ),
      )}
      {pinned.length > 0 && (
        <>
          <ul className="flex flex-col gap-0.5" data-testid="task-board-pinned">
            {pinned.map((task) => row(task))}
          </ul>
          <p className="text-meta text-muted-foreground px-3 pb-1.5 pt-6">{t('board.all')}</p>
        </>
      )}
      <ul className="flex flex-col gap-0.5" data-testid="task-board-all">
        {rest.map((task) => row(task))}
      </ul>
      <button
        type="button"
        onClick={onSelectRuns}
        aria-current={runsSelected ? 'true' : undefined}
        data-current={runsSelected ? '' : undefined}
        className={cn(
          'mt-6 flex min-h-14 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors duration-snap ease-out',
          runsSelected ? 'bg-sheet shadow-sm dark:shadow-sheet-pointer' : 'hover:bg-hover',
        )}
        data-testid="task-board-runs"
      >
        <History className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-name">{t('board.allRuns')}</span>
          <span className="text-meta text-muted-foreground">{t('board.allRunsHint')}</span>
        </span>
      </button>
    </nav>
  )
}

function TaskBoardRow({
  task,
  lastRun,
  selected,
  canManage,
  onSelect,
  onRerun,
}: {
  task: TaskView
  lastRun: TaskRunView | null
  selected: boolean
  canManage: boolean
  onSelect: (task: TaskView) => void
  onRerun: (task: TaskView) => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const newer = newerSinceRun(task.grounding, lastRun?.grounding ?? null).length
  const documents = task.grounding?.documents.length ?? 0
  const guidelines = task.grounding?.guidelines.length ?? 0
  const basis = task.grounding
    ? [
        t('grounding.documentCount', { count: documents }),
        guidelines > 0 ? t('grounding.guidelineCount', { count: guidelines }) : t('grounding.noGuideline'),
      ].join(' · ')
    : null
  const when = (task.scheduleCron || task.dueAt) && !task.enabled
    ? tj('list.disabled')
    : task.scheduleCron || task.dueAt
    ? whenSummary(tj, task, locale, { withTimezone: task.scheduleTimezone !== OFFICE_TIME_ZONE })
    : task.lastRunAt
      ? t('board.lastRun', { when: formatRelativeTime(task.lastRunAt, locale) })
      : t('board.neverRun')
  const meta = basis ? `${basis} · ${when}` : when

  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onSelect(task)}
        aria-current={selected ? 'true' : undefined}
        data-current={selected ? '' : undefined}
        className={cn(
          'flex min-h-14 w-full items-center gap-2.5 rounded-lg py-2 pl-3 pr-12 text-left transition-colors duration-snap ease-out',
          selected ? 'bg-sheet shadow-sm dark:shadow-sheet-pointer' : 'hover:bg-hover',
        )}
        data-testid="task-board-row"
        data-task-id={task.id}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn('text-name min-w-0 break-words', selected && 'font-semibold')}>{task.name}</span>
            {newer > 0 && (
              <span
                className={cn(
                  'text-meta text-muted-foreground inline-flex h-5 shrink-0 items-center rounded-full px-2',
                  selected ? 'bg-desk' : 'bg-selected',
                )}
                data-testid="task-board-newer"
              >
                {t('board.newer', { count: newer })}
              </span>
            )}
          </span>
          <span className="text-meta text-muted-foreground truncate" title={meta}>
            {meta}
          </span>
        </span>
      </button>
      {canManage && task.enabled && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground absolute right-2 top-1/2 size-8 -translate-y-1/2"
          aria-label={t('board.rerun', { name: task.name })}
          title={t('board.rerun', { name: task.name })}
          onClick={() => onRerun(task)}
          data-testid="task-board-rerun"
        >
          <RotateCw className="size-4" aria-hidden />
        </Button>
      )}
    </li>
  )
}
