'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { ChevronDown, MoreHorizontal, Pause, Pencil, Pin, Play, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { ReceiptWord } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatRelativeTime, formatShortDay, localCalendarDay } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { deleteJob, saveJobAsTemplate, setJobPinned, updateJob } from '@/adapters/api/jobs-client'
import { capturePosthog } from '@/lib/analytics/posthog'
import { whenSummary } from '@/features/jobs'
import { skillDisplayName } from '@/lib/skills/display-name'
import { versionsAsOf } from '../lib/grounding-diff'

interface TaskHeaderProps {
  projectId: string
  task: TaskView
  lastRun: TaskRunView | null
  exactFrom: TaskRunView | null
  newerCount: number
  running: boolean
  canManage: boolean
  onChanged: (task: TaskView) => void
  onDeleted: (taskId: string) => void
  onEdit: (task: TaskView) => void
  onRunLatest: () => void
  onRunExact: () => void
}

export function TaskHeader({
  projectId,
  task,
  lastRun,
  exactFrom,
  newerCount,
  running,
  canManage,
  onChanged,
  onDeleted,
  onEdit,
  onRunLatest,
  onRunExact,
}: TaskHeaderProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const [pinning, setPinning] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const pinned = task.pinnedAt !== null
  const scheduled = task.scheduleCron !== null || task.dueAt !== null

  const togglePin = async () => {
    setPinning(true)
    try {
      onChanged(await setJobPinned(projectId, task.id, !pinned))
    } catch {
      toast.error(t('pane.pinError'))
    } finally {
      setPinning(false)
    }
  }

  const toggleEnabled = async () => {
    const enabled = !task.enabled
    try {
      onChanged(await updateJob(projectId, task.id, { enabled }))
      capturePosthog('job_enabled_changed', { enabled })
    } catch {
      toast.error(tj('list.toggleError'))
    }
  }

  const saveTemplate = async () => {
    try {
      await saveJobAsTemplate(projectId, task.id)
      toast.success(t('pane.templateSaved'))
    } catch {
      toast.error(t('pane.templateError'))
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await deleteJob(projectId, task.id)
      capturePosthog('job_deleted', { output: task.output })
      setConfirmDelete(false)
      onDeleted(task.id)
    } catch {
      toast.error(tj('deleteDialog.error'))
    } finally {
      setDeleting(false)
    }
  }

  const meta = [
    task.skillName ? t('recommended.skill', { name: skillDisplayName(task.skillName) }) : null,
    formatRelativeTime(task.createdAt, locale),
    scheduled && !task.enabled ? tj('list.disabled') : whenSummary(tj, task, locale),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <header className="flex flex-wrap items-start gap-2.5" data-testid="task-header">
      <div className="flex min-w-[min(100%,22rem)] flex-1 flex-col gap-1">
        <h2 className="text-page-title text-balance min-w-0 break-words">{task.name}</h2>
        <span className="text-meta text-muted-foreground">{meta}</span>
      </div>
      {canManage && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-pressed={pinned}
            onClick={() => void togglePin()}
            disabled={pinning}
            data-testid="task-page-pin"
          >
            <Pin className="size-3.5" aria-hidden />
            <ReceiptWord done={pinned} word={t('pane.pin')} doneWord={t('pane.pinned')} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon" variant="secondary" className="size-8" aria-label={t('pane.more')} data-testid="task-page-more">
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
              <DropdownMenuItem onSelect={() => onEdit(task)}>
                <Pencil className="size-4" aria-hidden />
                {t('pane.edit')}
              </DropdownMenuItem>
              {scheduled && (
                <DropdownMenuItem onSelect={() => void toggleEnabled()} data-testid="task-page-toggle-enabled">
                  {task.enabled ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                  {task.enabled ? t('pane.pause') : t('pane.resume')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void saveTemplate()} data-testid="task-page-save-template">
                <Wand2 className="size-4" aria-hidden />
                <span className="flex flex-col">
                  <span>{t('pane.saveTemplate')}</span>
                  <span className="text-meta text-muted-foreground">{t('pane.saveTemplateHint')}</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                <Trash2 className="size-4" aria-hidden />
                {t('pane.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <RerunButton
            disabled={running || !task.enabled}
            running={running}
            ran={lastRun !== null || task.lastRunAt !== null}
            newerCount={newerCount}
            lastRun={lastRun}
            exactFrom={exactFrom}
            onLatest={onRunLatest}
            onExact={onRunExact}
            onChange={() => onEdit(task)}
          />
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        tone="destructive"
        title={tj('deleteDialog.title')}
        description={tj('deleteDialog.description', { name: task.name })}
        confirmLabel={tj('deleteDialog.confirm')}
        cancelLabel={tj('deleteDialog.cancel')}
        pending={deleting}
        onConfirm={remove}
      />
    </header>
  )
}

function RerunButton({
  disabled,
  running,
  ran,
  newerCount,
  lastRun,
  exactFrom,
  onLatest,
  onExact,
  onChange,
}: {
  disabled: boolean
  running: boolean
  ran: boolean
  newerCount: number
  lastRun: TaskRunView | null
  exactFrom: TaskRunView | null
  onLatest: () => void
  onExact: () => void
  onChange: () => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const exactAvailable = exactFrom !== null
  const exactOf = exactFrom ?? lastRun
  const exactDay = exactOf ? formatShortDay(localCalendarDay(new Date(versionsAsOf(exactOf))), locale) : ''
  if (!ran) {
    return (
      <Button
        type="button"
        size="sm"
        disabled={disabled}
        loading={running}
        onClick={onLatest}
        data-testid="task-page-rerun-latest"
      >
        {t('rerun.first')}
      </Button>
    )
  }
  return (
    <div className="inline-flex" data-testid="task-page-rerun">
      <Button
        type="button"
        size="sm"
        className="rounded-r-none"
        disabled={disabled}
        loading={running}
        onClick={onLatest}
        data-testid="task-page-rerun-latest"
      >
        {t('rerun.run')}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            className="border-primary-foreground/25 rounded-l-none border-l px-2.5"
            disabled={disabled}
            aria-label={t('rerun.options')}
            data-testid="task-page-rerun-options"
          >
            <ChevronDown className="size-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-96 max-w-[calc(100vw-2rem)]">
          <DropdownMenuItem onSelect={onLatest} data-testid="rerun-latest">
            <span className="flex flex-col">
              <span className="text-name">
                {t('rerun.latest')} <span className="text-muted-foreground font-normal">· {t('rerun.standard')}</span>
              </span>
              <span className="text-meta text-muted-foreground">
                {newerCount > 0 ? t('rerun.latestHint', { count: newerCount }) : t('rerun.latestHintNone')}
              </span>
            </span>
          </DropdownMenuItem>
          {lastRun && (
          <DropdownMenuItem onSelect={onExact} disabled={!exactAvailable} data-testid="rerun-exact">
            <span className="flex flex-col">
              <span className="text-name">{t('rerun.exact', { date: exactDay })}</span>
              {exactAvailable && (
                <span className="text-meta text-muted-foreground">
                  {newerCount > 0 ? t('rerun.exactHint', { count: newerCount }) : t('rerun.exactHintSame', { date: exactDay })}
                </span>
              )}
            </span>
          </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onChange} data-testid="rerun-change">
            <span className="flex flex-col">
              <span className="text-name">{t('rerun.change')}</span>
              <span className="text-meta text-muted-foreground">{t('rerun.changeHint')}</span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
