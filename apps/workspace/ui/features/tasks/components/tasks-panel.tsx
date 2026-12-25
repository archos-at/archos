'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Plus } from 'lucide-react'

import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { listJobs, listProjectRuns, listTaskTemplates, runJob, type Job } from '@/adapters/api/jobs-client'
import { toast } from 'sonner'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { cn } from '@/lib/utils'
import { AutomationPlaces } from './automation-places'
import { RunPage } from './run-page'
import { TaskBoard } from './task-board'
import { TaskPage } from './task-page'
import { draftFromTemplate } from '../lib/template-draft'
import { automationHrefs } from '../lib/automation-hrefs'
import type { ScheduleDraft } from '@/features/jobs/lib/schedule-draft'
import { ScheduleWizard } from '@/features/jobs/components/schedule-wizard'
import {
  TASK_LIST_PLACE,
  clearTemplateFromUrl,
  readPlaceFromUrl,
  readTemplateFromUrl,
  writePlaceToUrl,
  type PanelPlace,
} from '../lib/panel-url'
import { TaskList } from './task-list'
import { runProblem } from '../lib/run-problem'
import { type TaskFilter, type TaskRunView } from '../lib/task-view'

const RUN_LIST_PAGE = 200

export const TASKS_POLL_MS = 10_000

interface TasksPanelProps {
  projectId: string
  canManageJobs: boolean
  basePath?: string
  pathname?: string
}

function latestByTask(runs: readonly TaskRunView[]): (taskId: string) => TaskRunView | null {
  const latest = new Map<string, TaskRunView>()
  for (const run of runs) {
    if (!run.taskId) continue
    const known = latest.get(run.taskId)
    if (!known || run.createdAt > known.createdAt) latest.set(run.taskId, run)
  }
  return (taskId) => latest.get(taskId) ?? null
}

export function TasksPanel({
  projectId,
  canManageJobs,
  basePath,
  pathname,
}: TasksPanelProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tJobs = useTranslations(jobsCopy)
  const [tasks, setTasks] = useState<readonly TaskRunView[]>([])
  const [jobs, setJobs] = useState<readonly Job[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [jobsFailed, setJobsFailed] = useState(false)
  const [startingIds, setStartingIds] = useState<ReadonlySet<string>>(new Set())
  const startingRef = useRef(new Set<string>())
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [mode, setMode] = useState<'list' | 'wizard'>('list')
  const [editing, setEditing] = useState<Job | null>(null)
  const [wizardDraft, setWizardDraft] = useState<ScheduleDraft | null>(null)
  const [place, setPlace] = useState<PanelPlace>(TASK_LIST_PLACE)

  const firstLoadRef = useRef(true)
  const inFlightRef = useRef(false)
  const pendingRef = useRef(false)
  const generationRef = useRef(0)
  const projectIdRef = useRef(projectId)
  const runEverResolvedRef = useRef(false)

  const go = useCallback((next: PanelPlace, how: 'push' | 'replace' = 'push') => {
    setPlace(next)
    writePlaceToUrl(next, how)
  }, [])

  // The server renders the board, so the address is read after hydration.
  useLayoutEffect(() => {
    const fromUrl = readPlaceFromUrl()
    setPlace(fromUrl)
    writePlaceToUrl(fromUrl, 'replace')
    const onPopState = () => setPlace(readPlaceFromUrl())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const loadTasks = useCallback(
    async (quiet: boolean, startedFor: number): Promise<void> => {
      try {
        const rows = await listProjectRuns(projectId, { limit: RUN_LIST_PAGE })
        if (startedFor !== generationRef.current) return
        setTasks(rows)
        setFailed(false)
      } catch {
        if (startedFor !== generationRef.current) return
        if (!quiet) setFailed(true)
      }
    },
    [projectId],
  )

  const loadJobs = useCallback(
    async (quiet: boolean, startedFor: number): Promise<void> => {
      const next = await listJobs(projectId).catch(() => null)
      if (startedFor !== generationRef.current) return
      if (next) setJobs(next)
      if (next || !quiet) setJobsFailed(!next)
    },
    [projectId],
  )

  const load = useCallback(
    async (quiet: boolean): Promise<void> => {
      if (inFlightRef.current) {
        pendingRef.current = true
        return
      }
      inFlightRef.current = true
      const startedFor = generationRef.current
      try {
        await loadTasks(quiet, startedFor)
        await loadJobs(quiet, startedFor)
      } finally {
        if (startedFor === generationRef.current) {
          inFlightRef.current = false
          if (firstLoadRef.current) {
            firstLoadRef.current = false
            setLoading(false)
          }
          if (pendingRef.current) {
            pendingRef.current = false
            void load(true)
          }
        }
      }
    },
    [loadTasks, loadJobs],
  )

  useEffect(() => {
    generationRef.current += 1
    if (projectIdRef.current !== projectId) {
      projectIdRef.current = projectId
      go(TASK_LIST_PLACE, 'replace')
    }
    firstLoadRef.current = true
    inFlightRef.current = false
    setLoading(true)
    setFailed(false)
    setJobsFailed(false)
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const clearTimer = () => {
      if (timer) clearTimeout(timer)
      timer = null
    }

    const reschedule = () => {
      clearTimer()
      if (cancelled || document.visibilityState !== 'visible') return
      timer = setTimeout(tick, TASKS_POLL_MS)
    }

    const tick = () => {
      if (cancelled) return
      void load(true).finally(() => {
        if (cancelled) return
        if (document.visibilityState === 'visible') reschedule()
        else clearTimer()
      })
    }

    const onVisibilityChange = () => {
      if (cancelled) return
      if (document.visibilityState !== 'visible') {
        clearTimer()
        return
      }
      if (inFlightRef.current) return
      clearTimer()
      void load(true).finally(() => {
        if (!cancelled) reschedule()
      })
    }

    const onFocus = () => {
      if (!cancelled) void load(true)
    }

    void load(false).finally(() => {
      if (!cancelled) reschedule()
    })
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      clearTimer()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onFocus)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, load])

  const openTask = useCallback((job: Job) => go({ taskId: job.id, runId: null, allRuns: false }), [go])

  const openRun = useCallback(
    (run: TaskRunView) => go({ taskId: null, runId: run.id, allRuns: false }),
    [go],
  )

  const openCreate = useCallback(() => {
    setEditing(null)
    setWizardDraft(null)
    setMode('wizard')
  }, [])

  const openEdit = useCallback((job: Job) => {
    setWizardDraft(null)
    setEditing(job)
    setMode('wizard')
  }, [])

  const router = useRouter()
  const hrefs = automationHrefs(projectId, basePath)
  const fromRecommended = mode === 'wizard' && wizardDraft?.template != null

  const backToList = useCallback(() => {
    clearTemplateFromUrl()
    setEditing(null)
    setWizardDraft(null)
    setMode('list')
  }, [])

  const leaveWizard = useCallback(() => {
    if (fromRecommended) router.push(hrefs.recommended)
    else backToList()
  }, [fromRecommended, router, hrefs.recommended, backToList])

  useEffect(() => {
    const templateId = readTemplateFromUrl()
    if (!templateId || !canManageJobs) return
    let cancelled = false
    listTaskTemplates(projectId)
      .then((templates) => {
        const template = templates.find((row) => row.id === templateId)
        if (cancelled || !template) return
        setEditing(null)
        setWizardDraft(draftFromTemplate(template))
        setMode('wizard')
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [projectId, canManageJobs])

  const lastRunOf = useMemo(() => latestByTask(tasks), [tasks])
  const groundedRunOf = useMemo(() => latestByTask(tasks.filter((run) => run.grounding != null)), [tasks])

  const rerunFromList = useCallback(
    async (job: Job) => {
      if (startingRef.current.has(job.id)) return
      startingRef.current.add(job.id)
      setStartingIds(new Set(startingRef.current))
      try {
        const run = await runJob(projectId, job.id, { mode: 'latest' })
        if (run.status === 'skipped' || run.status === 'error' || run.status === 'failed') {
          toast.error(t('rerun.failed'), { description: t(runProblem(run).copyKey) })
          return
        }
        toast.success(t('rerun.started'))
        setJobs((prev) => prev.map((row) => (row.id === job.id ? { ...row, lastRunAt: new Date().toISOString() } : row)))
        void load(true)
      } catch {
        toast.error(t('rerun.failed'))
      } finally {
        startingRef.current.delete(job.id)
        setStartingIds(new Set(startingRef.current))
      }
    },
    [projectId, t, load],
  )

  const handleSaved = useCallback(
    (saved: Job) => {
      setJobs((prev) => (prev.some((job) => job.id === saved.id) ? prev.map((job) => (job.id === saved.id ? saved : job)) : [saved, ...prev]))
      void load(true)
      backToList()
      go({ taskId: saved.id, runId: null, allRuns: false })
    },
    [load, backToList, go],
  )

  const handleJobChanged = useCallback((next: Job) => {
    setJobs((prev) => prev.map((job) => (job.id === next.id ? next : job)))
  }, [])

  const handleJobDeleted = useCallback((jobId: string) => {
    setJobs((prev) => prev.filter((job) => job.id !== jobId))
    go(TASK_LIST_PLACE, 'replace')
  }, [go])

  const handlePromoteToTask = useCallback((draft: ScheduleDraft) => {
    setWizardDraft(draft)
    setEditing(null)
    setMode('wizard')
  }, [])

  const pickedRun = place.runId === null ? null : (tasks.find((row) => row.id === place.runId) ?? null)
  const shownTaskId = place.taskId ?? pickedRun?.taskId ?? null
  const shownTask = shownTaskId === null ? null : (jobs.find((job) => job.id === shownTaskId) ?? null)

  useEffect(() => {
    runEverResolvedRef.current = false
  }, [place.runId])

  useEffect(() => {
    if (pickedRun !== null) runEverResolvedRef.current = true
  }, [pickedRun])

  const isList = mode === 'list'
  const view = shownTask ? 'task' : place.runId !== null ? 'run' : place.allRuns ? 'runs' : 'board'
  const onBoard = isList && view === 'board'
  const paneRef = useRef<HTMLDivElement>(null)
  const boardScrollRef = useRef(0)
  const viewKey = shownTask ? `task:${shownTask.id}` : view
  const paneKey = isList
    ? viewKey
    : `wizard:${editing?.id ?? wizardDraft?.template?.id ?? 'new'}`
  useLayoutEffect(() => {
    const pane = paneRef.current
    if (!pane) return
    pane.scrollTop = onBoard ? boardScrollRef.current : 0
  }, [onBoard, paneKey])
  useSwapFade(paneRef, paneKey)
  const focusedPaneRef = useRef(paneKey)
  useEffect(() => {
    if (focusedPaneRef.current === paneKey) return
    focusedPaneRef.current = paneKey
    if (document.activeElement === document.body) paneRef.current?.focus({ preventScroll: true })
  }, [paneKey])
  const noTasks = !loading && !jobsFailed && jobs.length === 0

  const reload = () => {
    firstLoadRef.current = true
    setLoading(true)
    void load(false)
  }

  const feed = (
    <TaskList
      tasks={tasks}
      loading={loading}
      failed={failed}
      filter={filter}
      onFilterChange={setFilter}
      onSelectTask={openRun}
      onRetry={reload}
    />
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-testid="tasks-panel">
      <AutomationPlaces
        projectId={projectId}
        basePath={basePath}
        pathname={fromRecommended ? hrefs.recommended : pathname}
      />
      <ProjectSectionActions>
        {isList ? (
          <>
            {/* ONE create gesture: a task, whose third wizard step asks WHEN —
                answered with a rhythm it becomes a scheduled task, unanswered a
                manual one. There is no separate thing called a Zeitplan to
                create. Without `project:skills:manage` the reader gets no
                button rather than a dead end; the server enforces again. */}
            {canManageJobs ? (
              <Button size="sm" onClick={openCreate} data-testid="tasks-new">
                <Plus className="size-4" aria-hidden />
                {t('create.task')}
              </Button>
            ) : null}
          </>
        ) : (
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={leaveWizard} data-testid="wizard-leave">
            <ArrowLeft className="size-4" aria-hidden />
            {fromRecommended ? t('recommended.back') : tJobs('backToList')}
          </Button>
        )}
      </ProjectSectionActions>

      <div
        ref={paneRef}
        role="region"
        aria-label={shownTask && isList ? shownTask.name : t('places.tasks')}
        tabIndex={-1}
        className={cn('min-h-0 flex-1 overflow-y-auto', !isList && 'p-4 md:p-6')}
        onScroll={onBoard ? (event) => { boardScrollRef.current = event.currentTarget.scrollTop } : undefined}
        data-testid={isList ? 'tasks-view' : undefined}
        data-view={isList ? view : undefined}
      >
        {isList ? (
          <>
            {shownTask ? (
              <TaskPage
                key={shownTask.id}
                projectId={projectId}
                task={shownTask}
                lastRun={lastRunOf(shownTask.id)}
                lastGroundedRun={groundedRunOf(shownTask.id)}
                pickedRunId={place.runId}
                pickedRun={pickedRun}
                canManage={canManageJobs}
                onChanged={handleJobChanged}
                onDeleted={handleJobDeleted}
                onEdit={openEdit}
                onRan={() => void load(true)}
                onPickRun={(run) => go({ taskId: shownTask.id, runId: run?.id ?? null, allRuns: false }, 'replace')}
                onBack={() => go(TASK_LIST_PLACE)}
              />
            ) : view === 'run' ? (
              <RunPage
                projectId={projectId}
                run={pickedRun}
                resolving={loading}
                goneReason={runEverResolvedRef.current ? 'deleted' : 'unresolved'}
                canManageJobs={canManageJobs}
                onPromoteToTask={handlePromoteToTask}
                onBack={() => go({ taskId: null, runId: null, allRuns: true })}
              />
            ) : view === 'runs' ? (
              <div className="listing-container flex flex-col gap-4 px-4 pb-8 pt-4 md:px-8 [&>*]:max-w-4xl" data-testid="task-runs-page">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-muted-foreground -ml-2.5 self-start"
                  onClick={() => go(TASK_LIST_PLACE)}
                  data-testid="task-runs-back"
                >
                  <ArrowLeft className="size-4" aria-hidden />
                  {t('board.all')}
                </Button>
                <h2 className="text-page-title">{t('board.allRuns')}</h2>
                {feed}
              </div>
            ) : (
              <>
                <TaskBoard
                  tasks={jobs}
                  lastRunOf={lastRunOf}
                  loading={loading}
                  failed={jobsFailed}
                  onRetry={reload}
                  canManage={canManageJobs}
                  groundedRunOf={groundedRunOf}
                  startingIds={startingIds}
                  onSelect={openTask}
                  onRerun={(job) => void rerunFromList(job)}
                  onSelectRuns={noTasks ? undefined : () => go({ taskId: null, runId: null, allRuns: true })}
                />
                {noTasks && (
                  <div className="listing-container flex flex-col gap-4 px-4 pb-8 md:px-8 [&>*]:max-w-4xl" data-testid="task-runs-inline">
                    <h2 className="text-name">{t('board.allRuns')}</h2>
                    {feed}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <ScheduleWizard
            projectId={projectId}
            job={editing}
            draft={wizardDraft}
            onSaved={handleSaved}
            onCancel={leaveWizard}
          />
        )}
      </div>
    </div>
  )
}
