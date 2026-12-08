'use client'

import type { JSX } from 'react'
import { Pin, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatRelativeTime } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { whenSummary } from '@/features/jobs'
import { newerSinceRun } from '../lib/grounding-diff'
import { orderTasks } from '../lib/task-order'

interface TaskBoardColumnProps {
  tasks: readonly TaskView[]
  lastRunOf: (taskId: string) => TaskRunView | null
  loading: boolean
  selectedId: string | null
  canManage: boolean
  onSelect: (task: TaskView) => void
  onRerun: (task: TaskView) => void
}

export function TaskBoardColumn({
  tasks,
  lastRunOf,
  loading,
  selectedId,
  canManage,
  onSelect,
  onRerun,
}: TaskBoardColumnProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { pinned, rest } = orderTasks(tasks)

  if (loading) {
    return (
      <div className="flex flex-col gap-1 p-3" aria-hidden="true">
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
      <div className="flex flex-col gap-1 px-6 py-6">
        <p className="text-name">{t('board.empty')}</p>
        <p className="text-meta text-muted-foreground">{t('board.emptyHint')}</p>
      </div>
    )
  }

  const row = (task: TaskView, isPinned: boolean) => (
    <TaskBoardRow
      key={task.id}
      task={task}
      lastRun={lastRunOf(task.id)}
      pinned={isPinned}
      selected={task.id === selectedId}
      canManage={canManage}
      onSelect={onSelect}
      onRerun={onRerun}
    />
  )

  return (
    <nav className="flex flex-col gap-0.5 p-3" aria-label={t('places.tasks')} data-testid="task-board">
      {pinned.length > 0 && (
        <>
          <p className="text-meta text-muted-foreground flex items-center gap-1.5 px-3 pb-1.5 pt-1">
            <Pin className="size-3" aria-hidden />
            {t('board.pinned')}
          </p>
          <ul className="flex flex-col gap-0.5" data-testid="task-board-pinned">
            {pinned.map((task) => row(task, true))}
          </ul>
        </>
      )}
      <p className={cn('text-meta text-muted-foreground px-3 pb-1.5', pinned.length > 0 ? 'pt-5' : 'pt-1')}>
        {t('board.all')}
      </p>
      <ul className="flex flex-col gap-0.5" data-testid="task-board-all">
        {rest.map((task) => row(task, false))}
      </ul>
    </nav>
  )
}

function TaskBoardRow({
  task,
  lastRun,
  pinned,
  selected,
  canManage,
  onSelect,
  onRerun,
}: {
  task: TaskView
  lastRun: TaskRunView | null
  pinned: boolean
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
  const when = task.scheduleCron || task.dueAt
    ? whenSummary(tj, task, locale)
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
        className={cn(
          'flex min-h-14 w-full items-center gap-2.5 rounded-lg px-3 py-2 pr-12 text-left transition-colors duration-snap ease-out',
          selected ? 'bg-sheet shadow-xs' : 'hover:bg-hover',
        )}
        data-testid="task-board-row"
        data-task-id={task.id}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn('text-name truncate', pinned && selected && 'font-semibold')}>{task.name}</span>
          <span className="text-meta text-muted-foreground truncate">{meta}</span>
        </span>
        {newer > 0 && (
          <span className="text-meta text-foreground shrink-0 font-medium" data-testid="task-board-newer">
            {t('board.newer', { count: newer })}
          </span>
        )}
      </button>
      {canManage && task.enabled && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={cn(
            'absolute right-2 top-1/2 size-8 -translate-y-1/2',
            !pinned && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100',
          )}
          aria-label={t('board.rerun', { name: task.name })}
          onClick={() => onRerun(task)}
          data-testid="task-board-rerun"
        >
          <RotateCw className="size-4" aria-hidden />
        </Button>
      )}
    </li>
  )
}
