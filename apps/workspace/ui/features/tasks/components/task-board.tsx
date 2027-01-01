'use client'

import type { JSX, Ref } from 'react'
import { useRef } from 'react'
import Link from 'next/link'
import { MessageSquare } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatAbsoluteTime, formatMomentNamingToday } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { newerSinceRun } from '../lib/grounding-diff'
import { lastGroundedRunOf, lastRunOf } from '../lib/last-run'
import { hadItsTurn } from '../lib/one-off'
import { orderTasks } from '../lib/task-order'
import { taskThreadHref } from '../lib/task-view'
import { RunState } from './run-state'
import { WhenLine } from './when-line'

interface TaskBoardProps {
  projectId: string
  tasks: readonly TaskView[]
  loading: boolean
  failed?: boolean
  onRetry?: () => void
  mayManage: (task: TaskView) => boolean
  startingIds?: ReadonlySet<string>
  onSelect: (task: TaskView) => void
  onRun: (task: TaskView) => void
  onToggle: (task: TaskView, enabled: boolean) => void
}

const SHEET = 'bg-sheet overflow-hidden rounded-lg shadow-sm'

export function TaskBoardSkeleton(): JSX.Element {
  return (
    <div className="listing-container px-4 pt-6 md:px-8" aria-hidden="true" data-testid="task-board-loading">
      <div className={SHEET}>
        <div className="min-h-16.5 max-sm:min-h-20.5 flex items-center gap-4 px-4">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="mt-2 h-3 w-1/4" />
          </div>
          <Skeleton className="h-5 w-9 rounded-full" />
        </div>
      </div>
    </div>
  )
}

export function TaskBoard({
  projectId,
  tasks,
  loading,
  failed,
  onRetry,
  mayManage,
  startingIds,
  onSelect,
  onRun,
  onToggle,
}: TaskBoardProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { pinned, rest } = orderTasks(tasks)
  const ordered = [...pinned, ...rest]
  const frameRef = useRef<HTMLDivElement>(null)
  const stateKey = loading ? 'loading' : failed ? 'failed' : tasks.length === 0 ? 'empty' : 'board'
  useSwapFade(frameRef, stateKey)

  if (loading) return <TaskBoardSkeleton />

  return (
    <div key="settled" ref={frameRef}>
      <nav className="listing-container flex flex-col gap-6 px-4 pt-6 md:px-8" aria-label={t('places.tasks')} data-testid="task-board">
        {failed ? (
          <div data-testid="task-board-failed">
            <LoadError title={t('board.loadError')} onRetry={onRetry} />
          </div>
        ) : tasks.length === 0 ? (
          <div className={cn(SHEET, 'flex flex-col gap-1 p-6')} data-testid="task-board-empty">
            <p className="text-name">{t('board.empty')}</p>
            <p className="text-muted-foreground max-w-prose text-sm">{t('board.emptyHint')}</p>
          </div>
        ) : (
          <ul className={cn('@container/board', SHEET)} data-testid="task-board-all">
            <PresentRows>
            {ordered.map((task) => (
              <TaskBoardRow
                key={task.id}
                projectId={projectId}
                task={task}
                lastRun={lastRunOf(task)}
                groundedRun={lastGroundedRunOf(task)}
                starting={startingIds?.has(task.id) ?? false}
                manage={mayManage(task)}
                onSelect={onSelect}
                onRun={onRun}
                onToggle={onToggle}
              />
            ))}
            </PresentRows>
          </ul>
        )}
      </nav>
    </div>
  )
}

function LastRun({ projectId, run }: { projectId: string; run: TaskRunView }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const when = formatAbsoluteTime(run.createdAt, locale)
  const href = taskThreadHref(projectId, run)
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <RunState run={run} />
        <time className="text-meta text-muted-foreground truncate pl-4" dateTime={run.createdAt}>
          <span className="inline-block max-w-full truncate align-bottom first-letter:uppercase">{formatMomentNamingToday(run.createdAt, locale)}</span>
        </time>
      </span>
      {href && <MessageSquare className="text-muted-foreground size-4 shrink-0" aria-hidden />}
    </>
  )
  const box = 'bg-desk flex min-h-12 w-full items-center gap-3 rounded-control px-3 py-1.5'
  return href ? (
    <Link
      href={href}
      className={cn(box, 'hover:bg-selected transition-colors duration-snap ease-out motion-reduce:transition-none')}
      aria-label={t('runs.openLabel', { when })}
      data-testid="task-board-last-run"
    >
      {body}
    </Link>
  ) : (
    <span className={box} data-testid="task-board-last-run">
      {body}
    </span>
  )
}

function TaskBoardRow({
  ref,
  projectId,
  task,
  lastRun,
  groundedRun,
  starting,
  manage,
  onSelect,
  onRun,
  onToggle,
}: {
  ref?: Ref<HTMLLIElement>
  projectId: string
  task: TaskView
  lastRun: TaskRunView | null
  groundedRun: TaskRunView | null
  starting: boolean
  manage: boolean
  onSelect: (task: TaskView) => void
  onRun: (task: TaskView) => void
  onToggle: (task: TaskView, enabled: boolean) => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const newer = newerSinceRun(task.grounding, groundedRun?.grounding ?? null).length
  const scheduled = (task.scheduleCron !== null || task.dueAt !== null) && !hadItsTurn(task, lastRun)

  return (
    <li ref={ref} className="border-hairline hover:bg-hover relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 border-b px-4 py-3.5 transition-colors duration-snap ease-out last:border-b-0 motion-reduce:transition-none @min-[42rem]/board:grid-cols-[minmax(0,1fr)_16rem_5.5rem]">
      <button
        type="button"
        onClick={() => onSelect(task)}
        className="flex min-w-0 flex-col gap-0.5 text-left after:absolute after:inset-0"
        data-testid="task-board-row"
        data-task-id={task.id}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-name min-w-0 break-words">{task.name}</span>
          {newer > 0 && (
            <span className="arrives bg-selected text-meta text-muted-foreground inline-flex h-5 shrink-0 items-center rounded-full px-2 tabular-nums" data-testid="task-board-newer">
              {t('board.newer', { count: newer })}
            </span>
          )}
        </span>
        <WhenLine task={task} lastRun={lastRun} className="text-meta text-muted-foreground" testId="task-board-when" />
      </button>
      <div className="relative z-10 col-span-2 row-start-2 min-w-0 empty:hidden @min-[42rem]/board:col-span-1 @min-[42rem]/board:row-start-auto @min-[42rem]/board:empty:block">
        <Arrival>{lastRun && <LastRun projectId={projectId} run={lastRun} />}</Arrival>
      </div>
      <div className="relative z-10 col-start-2 row-start-1 flex justify-end @min-[42rem]/board:col-start-3">
        {!manage ? null : scheduled || !task.enabled ? (
          <Switch
            checked={task.enabled}
            onCheckedChange={(enabled) => onToggle(task, enabled)}
            aria-label={t(scheduled ? 'board.schedule' : 'board.resume', { name: task.name })}
            data-testid="task-board-toggle"
          />
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={t('board.run', { name: task.name })}
            loading={starting}
            onClick={() => onRun(task)}
            data-testid="task-board-run"
          >
            {t('board.start')}
          </Button>
        )}
      </div>
    </li>
  )
}
