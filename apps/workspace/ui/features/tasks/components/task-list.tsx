'use client'

import { useRef, type JSX } from 'react'
import { CircleDashed, Inbox } from 'lucide-react'

import { useHeightGlide } from '@/components/motion/height-glide'
import { LayoutGroup, motion, springGlide, useMotionToken } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { useSwapFade } from '@/hooks/use-swap-fade'
import {
  TASK_FILTERS,
  filterCounts,
  groupByRecency,
  matchesFilter,
  type TaskFilter,
  type TaskRunView,
} from '../lib/task-view'
import { TaskRunRow } from './task-run-row'

export interface TaskListProps {
  projectId: string
  tasks: readonly TaskRunView[]
  loading?: boolean
  failed?: boolean
  filter: TaskFilter
  onFilterChange: (filter: TaskFilter) => void
  onSaveAsTask?: (task: TaskRunView) => void
  onRetry?: () => void
}

export function TaskList({
  projectId,
  tasks,
  loading,
  failed,
  filter,
  onFilterChange,
  onSaveAsTask,
  onRetry,
}: TaskListProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const counts = filterCounts(tasks)
  const visible = tasks.filter((task) => matchesFilter(task, filter))
  const groups = groupByRecency(visible)
  const swapRef = useRef<HTMLDivElement>(null)
  useSwapFade(swapRef, filter)
  const stateRef = useRef<HTMLDivElement>(null)
  const stateKey = loading ? 'loading' : failed ? 'failed' : 'ready'
  useSwapFade(stateRef, stateKey)
  useHeightGlide(stateRef, stateKey)
  const glide = useMotionToken(springGlide)

  if (loading) {
    return (
      <div ref={stateRef} data-testid="task-list-loading">
        <div className="flex flex-col gap-3" aria-hidden="true">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="bg-muted/50 rounded-lg border p-3">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="mt-2.5 h-3.5 w-full" />
              <Skeleton className="mt-1.5 h-3.5 w-3/5" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (failed) {
    return (
      <div ref={stateRef}>
        <EmptyState
          icon={CircleDashed}
          tone="destructive"
          title={t('list.errorTitle')}
          description={t('list.errorDescription')}
          action={
            onRetry ? (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                {t('list.retry')}
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  return (
    <div ref={stateRef} data-testid="task-list">
      <ToggleGroup
        type="single"
        value={filter}
        onValueChange={(value) => {
          if ((TASK_FILTERS as readonly string[]).includes(value)) onFilterChange(value as TaskFilter)
        }}
        segmented
        size="sm"
        aria-label={t('filters.label')}
        className="mb-4 grid w-full grid-cols-2 gap-0.5 sm:flex sm:w-fit sm:gap-0"
        data-testid="task-filters"
      >
        {TASK_FILTERS.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            data-testid={`task-filter-${option}`}
            className="shrink-0"
          >
            {t(`filters.${option}`)}
            {counts[option] > 0 && (
              <CountPill
                tone={option === 'unreviewed' && counts.unreviewed > 0 ? 'attention' : 'muted'}
                count={counts[option]}
              />
            )}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {/* The rows a filter press replaced fade in (`useSwapFade`). */}
      <div ref={swapRef}>
        {visible.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={filter === 'all' ? t('list.emptyTitle') : t(`list.emptyFiltered.${filter}`)}
            description={filter === 'all' ? t('list.emptyDescription') : undefined}
            action={
              filter === 'all' ? undefined : (
                <Button variant="secondary" size="sm" onClick={() => onFilterChange('all')}>
                  {t('filters.showAll')}
                </Button>
              )
            }
          />
        ) : (
          <LayoutGroup key={filter}>
            <div className="flex flex-col gap-6" data-testid="task-groups">
              {groups.map((group) => (
                <motion.section
                  key={group.bucket}
                  layout="position"
                  transition={glide}
                  aria-label={t(`buckets.${group.bucket}`)}
                >
                  <SectionLabel as="h2" className="mb-2">
                    {t(`buckets.${group.bucket}`)}
                  </SectionLabel>
                  <ul className="bg-sheet overflow-hidden rounded-lg shadow-sm" data-testid="task-rows">
                    {group.tasks.map((task) => (
                      <TaskRunRow key={task.id} projectId={projectId} task={task} onSaveAsTask={onSaveAsTask} />
                    ))}
                  </ul>
                </motion.section>
              ))}
            </div>
          </LayoutGroup>
        )}
      </div>
    </div>
  )
}
