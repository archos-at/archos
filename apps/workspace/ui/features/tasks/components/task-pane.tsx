'use client'

import type { JSX } from 'react'
import { useCallback, useState } from 'react'
import { ChevronDown, MoreHorizontal, Pause, Pencil, Pin, Play, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatRelativeTime, formatShortDay, localCalendarDay } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import {
  deleteJob,
  runJob,
  saveJobAsTemplate,
  setJobPinned,
  updateJob,
  JobApiError,
  type RunJobOptions,
} from '@/adapters/api/jobs-client'
import { capturePosthog } from '@/lib/analytics/posthog'
import { whenSummary } from '@/features/jobs'
import { newerSinceRun, versionsAsOf, type NewerDocument } from '../lib/grounding-diff'
import { RunLedger } from './run-ledger'
import { TaskTemplateOrigin } from './task-template-origin'
import { skillDisplayName } from '@/lib/skills/display-name'

interface TaskPaneProps {
  projectId: string
  task: TaskView
  lastRun: TaskRunView | null
  canManage: boolean
  onChanged: (task: TaskView) => void
  onDeleted: (taskId: string) => void
  onEdit: (task: TaskView) => void
  onRan: () => void
  onOpenRun: (run: TaskRunView) => void
}

export function TaskPane({
  projectId,
  task,
  lastRun: lastProjectRun,
  canManage,
  onChanged,
  onDeleted,
  onEdit,
  onRan,
  onOpenRun,
}: TaskPaneProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const [running, setRunning] = useState(false)
  const [pinning, setPinning] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [refreshToken, setRefreshToken] = useState(0)
  const [ledgerLast, setLedgerLast] = useState<TaskRunView | null>(null)
  const lastRun = ledgerLast ?? lastProjectRun
  const newer = newerSinceRun(task.grounding, lastRun?.grounding ?? null)
  const pinned = task.pinnedAt !== null

  const onLedgerLoaded = useCallback((runs: TaskRunView[]) => setLedgerLast(runs[0] ?? null), [])

  const run = async (options: RunJobOptions, from?: TaskRunView) => {
    const exactWhen = from ? formatShortDay(localCalendarDay(new Date(versionsAsOf(from))), locale) : undefined
    setRunning(true)
    try {
      const result = await runJob(projectId, task.id, options)
      if (result.status === 'skipped') {
        toast.warning(tj('run.skipped'), { description: result.error ?? undefined })
      } else if (result.status === 'error' || result.status === 'failed') {
        toast.error(t('rerun.failed'), { description: result.error ?? undefined })
      } else {
        capturePosthog('job_run_submitted', { output: task.output, rerun_mode: options.mode ?? 'latest' })
        toast.success(exactWhen ? t('rerun.startedExact', { when: exactWhen }) : t('rerun.started'))
        onChanged({ ...task, lastRunAt: new Date().toISOString() })
        setRefreshToken((token) => token + 1)
        onRan()
      }
    } catch (error) {
      if (error instanceof JobApiError && error.status === 409) {
        onChanged({ ...task, enabled: false })
        toast.error(tj('run.disabled'))
      } else {
        toast.error(t('rerun.failed'))
      }
    } finally {
      setRunning(false)
    }
  }

  const repeat = (from: TaskRunView) =>
    void run({ mode: 'exact', fromRunId: from.id }, from)

  const togglePin = async () => {
    setPinning(true)
    try {
      onChanged(await setJobPinned(projectId, task.id, !pinned))
    } catch {
      toast.error(tj('run.error'))
    } finally {
      setPinning(false)
    }
  }

  const scheduled = task.scheduleCron !== null || task.dueAt !== null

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
    <div className="flex flex-col gap-6" data-testid="task-pane">
      <header className="flex flex-wrap items-start gap-2.5">
        <div className="flex min-w-[min(100%,22rem)] flex-1 flex-col gap-1">
          <h2 className="text-page-title text-balance min-w-0 break-words">{task.name}</h2>
          <span className="text-meta text-muted-foreground">{meta}</span>
        </div>
        {canManage && (
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-pressed={pinned}
              onClick={() => void togglePin()}
              disabled={pinning}
              data-testid="task-pane-pin"
            >
              <Pin className="size-3.5" aria-hidden />
              {pinned ? t('pane.pinned') : t('pane.pin')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="icon" variant="secondary" className="size-8" aria-label={t('pane.more')} data-testid="task-pane-more">
                  <MoreHorizontal className="size-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                <DropdownMenuItem onSelect={() => onEdit(task)}>
                  <Pencil className="size-4" aria-hidden />
                  {t('pane.edit')}
                </DropdownMenuItem>
                {scheduled && (
                  <DropdownMenuItem onSelect={() => void toggleEnabled()} data-testid="task-pane-toggle-enabled">
                    {task.enabled ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                    {task.enabled ? t('pane.pause') : t('pane.resume')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => void saveTemplate()} data-testid="task-pane-save-template">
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
              newerCount={newer.length}
              lastRun={lastRun}
              onLatest={() => void run({ mode: 'latest' })}
              onExact={() => lastRun && repeat(lastRun)}
              onChange={() => onEdit(task)}
            />
          </div>
        )}
      </header>

      <TaskTemplateOrigin projectId={projectId} task={task} canManage={canManage} onChanged={onChanged} onEdit={onEdit} />

      <section className="flex flex-col gap-2.5" aria-label={t('pane.basis')} data-testid="task-pane-basis">
        <SectionLabel as="h3">{t('pane.basis')}</SectionLabel>
        {task.grounding ? (
          <>
            {task.grounding.documents.length > 0 && (
              <div className="flex max-w-xl flex-wrap gap-1.5">
                {task.grounding.documents.map((doc) => {
                  const moved = newer.find((entry) => entry.documentId === doc.documentId)
                  const read = moved ? moved.readLabel : (doc.current?.versionLabel ?? null)
                  return (
                    <span
                      key={doc.documentId}
                      className="bg-sheet text-meta inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2.5 shadow-press"
                      data-testid="task-pane-basis-file"
                    >
                      <span className="truncate">{doc.name}</span>
                      {read && <span className="text-muted-foreground shrink-0">· {read}</span>}
                      {moved && <NewerMark moved={moved} />}
                    </span>
                  )
                })}
              </div>
            )}
            {task.grounding.guidelines.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {task.grounding.guidelines.map((guideline) => (
                  <span key={`${guideline.kind}:${guideline.id}`} className="bg-desk text-meta inline-flex h-6 items-center rounded-full px-2.5">
                    {guideline.label}
                  </span>
                ))}
              </div>
            )}
            {newer.length > 0 && (
              <p className="text-muted-foreground text-sm" data-testid="task-pane-newer">
                {t('pane.newerCount', { count: newer.length })}
              </p>
            )}
          </>
        ) : (
          <p className="text-muted-foreground text-sm">{t('pane.noBasis')}</p>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-label={t('pane.runs')}>
        <SectionLabel as="h3">{t('pane.runs')}</SectionLabel>
        <RunLedger
          projectId={projectId}
          taskId={task.id}
          refreshToken={refreshToken}
          current={task.grounding}
          canRepeat={canManage && task.enabled}
          onRepeat={repeat}
          onOpen={onOpenRun}
          onLoaded={onLedgerLoaded}
        />
        <p className="text-meta text-muted-foreground">{t('pane.runsHint')}</p>
      </section>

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
    </div>
  )
}

function RerunButton({
  disabled,
  running,
  newerCount,
  lastRun,
  onLatest,
  onExact,
  onChange,
}: {
  disabled: boolean
  running: boolean
  newerCount: number
  lastRun: TaskRunView | null
  onLatest: () => void
  onExact: () => void
  onChange: () => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const exactAvailable = lastRun?.grounding != null
  const exactDay = lastRun ? formatShortDay(localCalendarDay(new Date(versionsAsOf(lastRun))), locale) : ''
  return (
    <div className="inline-flex" data-testid="task-pane-rerun">
      <Button
        type="button"
        size="sm"
        className="rounded-r-none"
        disabled={disabled}
        aria-busy={running}
        onClick={onLatest}
        data-testid="task-pane-rerun-latest"
      >
        {running && <Spinner size="sm" aria-hidden />}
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
            data-testid="task-pane-rerun-options"
          >
            <ChevronDown className="size-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-96">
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

function NewerMark({ moved }: { moved: NewerDocument }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <span className="text-muted-foreground shrink-0" data-testid="task-pane-newer-mark">
      {moved.versionLabel ? `· ${t('runs.newerMark', { label: moved.versionLabel })}` : `· ${t('runs.newerMarkUnlabelled')}`}
    </span>
  )
}
