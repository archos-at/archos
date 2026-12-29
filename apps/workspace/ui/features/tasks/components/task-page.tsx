'use client'

import type { JSX } from 'react'
import { useCallback, useState } from 'react'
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
import { latestGrounded, newerSinceRun, versionsAsOf } from '../lib/grounding-diff'
import { runProblem } from '../lib/run-problem'
import { RunLedger } from './run-ledger'
import { HowItWorks } from './how-it-works'
import { TaskHeader } from './task-header'
import { TaskTemplateOrigin } from './task-template-origin'

interface TaskPageProps {
  projectId: string
  task: TaskView
  lastRun: TaskRunView | null
  lastGroundedRun: TaskRunView | null
  canManage: boolean
  canPin: boolean
  onChanged: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onChangeInChat: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onRan: () => void
  onBack: () => void
}

export function TaskPage({
  projectId,
  task,
  lastRun: lastProjectRun,
  lastGroundedRun,
  canManage,
  canPin,
  onChanged,
  onDelete,
  onChangeInChat,
  onEdit,
  onRan,
  onBack,
}: TaskPageProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const [running, setRunning] = useState(false)
  const [refreshToken, setRefreshToken] = useState(0)
  const [ledgerRuns, setLedgerRuns] = useState<TaskRunView[] | null>(null)
  const lastRun = ledgerRuns ? (ledgerRuns[0] ?? null) : lastProjectRun
  const basedOn = latestGrounded(ledgerRuns ?? []) ?? lastGroundedRun
  const newer = newerSinceRun(task.grounding, basedOn?.grounding ?? null)

  const onLedgerLoaded = useCallback((runs: TaskRunView[]) => setLedgerRuns(runs), [])

  const run = async (options: RunJobOptions, from?: TaskRunView) => {
    const exactWhen = from ? formatShortDay(localCalendarDay(new Date(versionsAsOf(from))), locale) : undefined
    setRunning(true)
    try {
      const result = await runJob(projectId, task.id, options)
      if (result.status === 'skipped') {
        toast.warning(tj('run.skipped'), { description: t(runProblem(result).copyKey) })
      } else if (result.status === 'error' || result.status === 'failed') {
        toast.error(t('rerun.failed'), { description: t(runProblem(result).copyKey) })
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
        {t('places.label')}
      </Button>

      <TaskHeader
        projectId={projectId}
        task={task}
        lastRun={lastRun}
        running={running}
        canManage={canManage}
        canPin={canPin}
        onChanged={onChanged}
        onDelete={onDelete}
        onEdit={onEdit}
        onRun={() => void run({ mode: 'latest' })}
        onChangeInChat={() => onChangeInChat(task)}
      />

      <section className="flex flex-col gap-2" aria-label={t('pane.runs')}>
        <SectionLabel as="h3">{t('pane.runs')}</SectionLabel>
        <RunLedger
          projectId={projectId}
          taskId={task.id}
          refreshToken={refreshToken}
          current={task.grounding}
          canRepeat={canManage && task.enabled}
          onRepeat={repeat}
          onLoaded={onLedgerLoaded}
          latestKnown={lastProjectRun}
          neverRan={task.lastRunAt === null && lastProjectRun === null}
        />
      </section>

      <HowItWorks task={task} newer={newer} />

      <TaskTemplateOrigin projectId={projectId} task={task} canManage={canManage} onChanged={onChanged} onEdit={onEdit} />
    </div>
  )
}
