'use client'

import type { JSX, ReactNode } from 'react'
import { useRef } from 'react'
import { ChevronRight, History, Pin, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE, formatRelativeTime } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { whenSummary } from '@/features/jobs'
import { newerSinceRun } from '../lib/grounding-diff'
import { orderTasks } from '../lib/task-order'
import { RunState } from './run-state'
import { TaskBoardUpcoming } from './task-board-upcoming'

interface TaskBoardProps {
  tasks: readonly TaskView[]
  lastRunOf: (taskId: string) => TaskRunView | null
  loading: boolean
  failed?: boolean
  onRetry?: () => void
  canManage: boolean
  groundedRunOf?: (taskId: string) => TaskRunView | null
  startingIds?: ReadonlySet<string>
  onSelect: (task: TaskView) => void
  onRerun: (task: TaskView) => void
  onSelectRuns?: () => void
}

const SHEET = 'bg-sheet overflow-hidden rounded-lg shadow-sm'

export function TaskBoard({ tasks, lastRunOf, loading, failed, onRetry, canManage, groundedRunOf = lastRunOf, startingIds, onSelect, onRerun, onSelectRuns }: TaskBoardProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { pinned, rest } = orderTasks(tasks)
  const frameRef = useRef<HTMLDivElement>(null)
  const stateKey = loading ? 'loading' : failed ? 'failed' : tasks.length === 0 ? 'empty' : 'board'
  useSwapFade(frameRef, stateKey)
  useHeightGlide(frameRef, stateKey)

  const rows = (list: readonly TaskView[], testId: string) => (
    <ul className={SHEET} data-testid={testId}>
      {list.map((task) => (
        <TaskBoardRow key={task.id} task={task} lastRun={lastRunOf(task.id)} groundedRun={groundedRunOf(task.id)} starting={startingIds?.has(task.id) ?? false} canManage={canManage} onSelect={onSelect} onRerun={onRerun} />
      ))}
    </ul>
  )

  const group = (label: ReactNode, list: readonly TaskView[], testId: string) => (
    <section className="flex flex-col gap-2">
      <SectionLabel as="h2" className="flex items-center gap-1.5">
        {label}
      </SectionLabel>
      {rows(list, testId)}
    </section>
  )

  if (loading) {
    return (
      <div className="listing-container px-4 pt-6 md:px-8" aria-hidden="true" data-testid="task-board-loading">
        <div className={SHEET}>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="border-hairline border-b px-3 py-2.5 last:border-b-0">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="mt-1.5 h-3 w-1/4" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div key="settled" ref={frameRef}>
      <nav className="listing-container flex flex-col gap-6 px-4 pb-8 pt-6 md:px-8" aria-label={t('places.tasks')} data-testid="task-board">
        {failed ? (
          <div data-testid="task-board-failed">
            <LoadError title={t('board.loadError')} onRetry={onRetry} />
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col gap-1" data-testid="task-board-empty">
            <p className="text-name">{t('board.empty')}</p>
            <p className="text-meta text-muted-foreground">{t('board.emptyHint')}</p>
          </div>
        ) : (
          <>
            <TaskBoardUpcoming tasks={tasks} onSelect={onSelect} />
            {pinned.length > 0 &&
              group(
                <>
                  <Pin className="size-3" aria-hidden />
                  {t('board.pinned')}
                </>,
                pinned,
                'task-board-pinned',
              )}
            {rest.length > 0 && group(t('board.all'), rest, 'task-board-all')}
          </>
        )}
        {onSelectRuns && (
          <button
            type="button"
            onClick={onSelectRuns}
            className={cn(SHEET, 'hover:bg-sheet-hover flex min-h-14 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors duration-snap ease-out')}
            data-testid="task-board-runs"
          >
            <History className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-name">{t('board.allRuns')}</span>
              <span className="text-meta text-muted-foreground">{t('board.allRunsHint')}</span>
            </span>
            <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
          </button>
        )}
      </nav>
    </div>
  )
}

function TaskBoardRow({
  task,
  lastRun,
  groundedRun,
  starting,
  canManage,
  onSelect,
  onRerun,
}: {
  task: TaskView
  lastRun: TaskRunView | null
  groundedRun: TaskRunView | null
  starting: boolean
  canManage: boolean
  onSelect: (task: TaskView) => void
  onRerun: (task: TaskView) => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const newer = newerSinceRun(task.grounding, groundedRun?.grounding ?? null).length
  const documents = (task.grounding?.documents.length ?? 0) + (task.grounding?.hiddenDocuments ?? 0)
  const guidelines = task.grounding?.guidelines.length ?? 0
  const basis = task.grounding
    ? [
        t('grounding.documentCount', { count: documents }),
        guidelines > 0 ? t('grounding.guidelineCount', { count: guidelines }) : t('grounding.noGuideline'),
      ].join(' · ')
    : null
  const scheduled = task.scheduleCron !== null || task.dueAt !== null
  const when =
    scheduled && !task.enabled
      ? tj('list.disabled')
      : whenSummary(tj, task, locale, { withTimezone: task.scheduleTimezone !== OFFICE_TIME_ZONE })
  const meta = basis ? `${basis} · ${when}` : when
  const runLabel = t(lastRun || task.lastRunAt ? 'board.rerun' : 'board.run', { name: task.name })

  return (
    <li className="border-hairline group relative border-b last:border-b-0">
      <button
        type="button"
        onClick={() => onSelect(task)}
        className="hover:bg-hover flex min-h-14 w-full flex-wrap items-center gap-x-4 gap-y-1 py-2.5 pl-3 pr-12 text-left transition-colors duration-snap ease-out md:flex-nowrap"
        data-testid="task-board-row"
        data-task-id={task.id}
      >
        <span className="flex min-w-0 basis-full flex-col gap-0.5 md:flex-1 md:basis-0">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-name min-w-0 break-words">{task.name}</span>
            {newer > 0 && (
              <span className="bg-selected text-meta text-muted-foreground inline-flex h-5 shrink-0 items-center rounded-full px-2" data-testid="task-board-newer">
                {t('board.newer', { count: newer })}
              </span>
            )}
          </span>
          <span className="text-meta text-muted-foreground truncate" title={meta}>
            {meta}
          </span>
        </span>
        <span className="flex min-w-0 md:w-56 md:shrink-0" data-testid="task-board-last-run">
          {lastRun ? (
            <RunState status={lastRun.status} when={formatRelativeTime(lastRun.createdAt, locale)} />
          ) : (
            <span className="text-meta text-muted-foreground truncate">
              {task.lastRunAt ? t('board.lastRun', { when: formatRelativeTime(task.lastRunAt, locale) }) : t('board.neverRun')}
            </span>
          )}
        </span>
      </button>
      {canManage && task.enabled && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground absolute right-2 top-1/2 size-8 -translate-y-1/2"
          aria-label={runLabel}
          title={runLabel}
          loading={starting}
          onClick={() => onRerun(task)}
          data-testid="task-board-rerun"
        >
          <RotateCw className="size-4" aria-hidden />
        </Button>
      )}
    </li>
  )
}
