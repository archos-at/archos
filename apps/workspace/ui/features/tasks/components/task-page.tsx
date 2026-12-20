'use client'

import type { JSX } from 'react'
import { useCallback, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { runJob, JobApiError, type RunJobOptions } from '@/adapters/api/jobs-client'
import { capturePosthog } from '@/lib/analytics/posthog'
import { newerSinceRun, versionsAsOf } from '../lib/grounding-diff'
import { RunLedger } from './run-ledger'
import { RunResult } from './run-result'
import { TaskBasis } from './task-basis'
import { TaskHeader } from './task-header'
import { TaskTemplateOrigin } from './task-template-origin'

interface TaskPageProps {
  projectId: string
  task: TaskView
  lastRun: TaskRunView | null
  pickedRunId: string | null
  pickedRun: TaskRunView | null
  canManage: boolean
  onChanged: (task: TaskView) => void
  onDeleted: (taskId: string) => void
  onEdit: (task: TaskView) => void
  onRan: () => void
  onPickRun: (run: TaskRunView | null) => void
  onBack: () => void
}

export function TaskPage({
  projectId,
  task,
  lastRun: lastProjectRun,
  pickedRunId,
  pickedRun,
  canManage,
  onChanged,
  onDeleted,
  onEdit,
  onRan,
  onPickRun,
  onBack,
}: TaskPageProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const [running, setRunning] = useState(false)
  const [refreshToken, setRefreshToken] = useState(0)
  const [ledgerRuns, setLedgerRuns] = useState<TaskRunView[] | null>(null)
  const lastRun = ledgerRuns ? (ledgerRuns[0] ?? null) : lastProjectRun
  const picked = pickedRunId ? (ledgerRuns?.find((row) => row.id === pickedRunId) ?? pickedRun) : null
  const shownRun = picked ?? lastRun
  const newer = newerSinceRun(task.grounding, lastRun?.grounding ?? null)

  const resultRef = useRef<HTMLDivElement>(null)

  const onLedgerLoaded = useCallback((runs: TaskRunView[]) => setLedgerRuns(runs), [])

  const showRun = (picked: TaskRunView) => {
    onPickRun(picked.id === lastRun?.id ? null : picked)
    resultRef.current?.scrollIntoView?.({ block: 'start' })
  }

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
        onPickRun(null)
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

  const repeat = (from: TaskRunView) => void run({ mode: 'exact', fromRunId: from.id }, from)

  return (
    <div className="listing-container flex flex-col gap-6 px-4 pb-8 pt-4 md:px-8 [&>*]:max-w-4xl" data-testid="task-page">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-muted-foreground -ml-2.5 self-start"
        onClick={onBack}
        data-testid="task-page-back"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('board.all')}
      </Button>

      <TaskHeader
        projectId={projectId}
        task={task}
        lastRun={lastRun}
        newerCount={newer.length}
        running={running}
        canManage={canManage}
        onChanged={onChanged}
        onDeleted={onDeleted}
        onEdit={onEdit}
        onRunLatest={() => void run({ mode: 'latest' })}
        onRunExact={() => lastRun && repeat(lastRun)}
      />

      {shownRun ? (
        <div ref={resultRef} className="scroll-mt-4">
          <RunResult
            key={shownRun.id}
            projectId={projectId}
            run={shownRun}
            label={shownRun.id === lastRun?.id ? t('result.latest') : t('detail.result')}
            onShowLatest={shownRun.id === lastRun?.id ? undefined : () => onPickRun(null)}
          />
        </div>
      ) : (
        <section className="flex flex-col gap-2.5" aria-label={t('detail.result')} data-testid="run-result-none">
          <SectionLabel as="h3">{t('result.latest')}</SectionLabel>
          <p className="bg-sheet text-muted-foreground rounded-lg p-4 text-sm shadow-sm md:p-6">{t('result.none')}</p>
        </section>
      )}

      <TaskTemplateOrigin projectId={projectId} task={task} canManage={canManage} onChanged={onChanged} onEdit={onEdit} />

      <TaskBasis task={task} newer={newer} />

      <section className="flex flex-col gap-2" aria-label={t('pane.runs')}>
        <SectionLabel as="h3">{t('pane.runs')}</SectionLabel>
        <RunLedger
          projectId={projectId}
          taskId={task.id}
          refreshToken={refreshToken}
          current={task.grounding}
          canRepeat={canManage && task.enabled}
          shownId={shownRun?.id ?? null}
          onRepeat={repeat}
          onOpen={showRun}
          onLoaded={onLedgerLoaded}
        />
        <p className="text-meta text-muted-foreground">{t('pane.runsHint')}</p>
      </section>
    </div>
  )
}
