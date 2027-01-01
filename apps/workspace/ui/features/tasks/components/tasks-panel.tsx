'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Plus } from 'lucide-react'

import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { deleteJob, listJobs, listProjectRuns, runJob, updateJob, type Job } from '@/adapters/api/jobs-client'
import { toast } from 'sonner'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { capturePosthog } from '@/lib/analytics/posthog'
import { carryToChat } from '@/shared/carried-to-chat'
import { cn } from '@/lib/utils'
import { AutomationPlaces } from './automation-places'
import { RunLinkNotice } from './run-link-notice'
import { TaskBoard } from './task-board'
import { TaskPage } from './task-page'
import { TaskPageSkeleton } from './task-page-skeleton'
import type { ScheduleDraft } from '@/features/jobs/lib/schedule-draft'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { ScheduleWizard, type ScheduleWizardHandle } from '@/features/jobs/components/schedule-wizard'
import {
  TASK_LIST_PLACE,
  readPlaceFromUrl,
  samePlace,
  writePlaceToUrl,
  type PanelPlace,
} from '../lib/panel-url'
import { Suggestions, SuggestionsSkeleton } from './suggestions'
import { TaskList } from './task-list'
import { freshList } from '../lib/fresh-list'
import { lastGroundedRunOf, lastRunOf } from '../lib/last-run'
import { runProblem } from '../lib/run-problem'
import { taskThreadHref, type TaskFilter, type TaskRunView } from '../lib/task-view'

const RUN_LIST_PAGE = 200

export const TASKS_POLL_MS = 10_000

interface TasksPanelProps {
  projectId: string
  /** Schedules and pins; `canEdit` alone sets up and runs what is on demand. */
  canManageJobs: boolean
  canEdit?: boolean
  basePath?: string
  pathname?: string
}

const showsRuns = (place: PanelPlace): boolean => place.allRuns || place.runId !== null

export function TasksPanel({
  projectId,
  canManageJobs,
  canEdit = canManageJobs,
  basePath,
  pathname,
}: TasksPanelProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tJobs = useTranslations(jobsCopy)
  const [runs, setRuns] = useState<readonly TaskRunView[] | null>(null)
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
  const [goneTaskId, setGoneTaskId] = useState<string | null>(null)

  const firstLoadRef = useRef(true)
  const inFlightRef = useRef(false)
  const pendingRef = useRef(false)
  const generationRef = useRef(0)
  const changes = useRef(0)
  const changedAt = useRef(new Map<string, number>())
  const saving = useRef(new Map<string, number>())
  const runsAskedFor = useRef<number | null>(null)
  const projectIdRef = useRef(projectId)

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

  const loadRuns = useCallback(
    async (startedFor: number): Promise<void> => {
      if (runsAskedFor.current === startedFor) return
      runsAskedFor.current = startedFor
      try {
        const rows = await listProjectRuns(projectId, { limit: RUN_LIST_PAGE })
        if (startedFor !== generationRef.current) return
        setRuns(rows)
        setFailed(false)
      } catch {
        if (startedFor === generationRef.current) setFailed(true)
      } finally {
        if (runsAskedFor.current === startedFor) runsAskedFor.current = null
      }
    },
    [projectId],
  )

  const loadJobs = useCallback(
    async (quiet: boolean, startedFor: number): Promise<void> => {
      const askedAt = changes.current
      const changedMeanwhile = (id: string) => (saving.current.get(id) ?? 0) > 0 || (changedAt.current.get(id) ?? 0) > askedAt
      const next = await listJobs(projectId).catch(() => null)
      if (startedFor !== generationRef.current) return
      if (next) setJobs((shown) => freshList(shown, next, changedMeanwhile))
      if (next || !quiet) setJobsFailed(!next)
      if (changes.current > askedAt) pendingRef.current = true
      const asked = readPlaceFromUrl().taskId
      setGoneTaskId(asked !== null && (changedMeanwhile(asked) || next?.some((job) => job.id === asked)) ? null : asked)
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
        await Promise.all([loadJobs(quiet, startedFor), showsRuns(readPlaceFromUrl()) ? loadRuns(startedFor) : null])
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
    [loadRuns, loadJobs],
  )

  useEffect(() => {
    generationRef.current += 1
    if (projectIdRef.current !== projectId) {
      projectIdRef.current = projectId
      setRuns(null)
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

  const mayManage = useCallback((job: Job) => (job.scheduleCron ? canManageJobs : canEdit), [canManageJobs, canEdit])

  const openEdit = useCallback((job: Job) => {
    setWizardDraft(null)
    setEditing(job)
    setMode('wizard')
  }, [])

  const router = useRouter()
  const askInChat = useCallback(
    (message: string) => {
      carryToChat({ files: [], message })
      router.push(`/app/projects/${encodeURIComponent(projectId)}/chat?new=1`)
    },
    [projectId, router],
  )

  const backToList = useCallback(() => {
    setEditing(null)
    setWizardDraft(null)
    setMode('list')
  }, [])

  const wizardRef = useRef<ScheduleWizardHandle>(null)
  const afterLeaving = useRef<PanelPlace | null>(null)
  const leaving = useUnsavedEditGuard({
    dirty: () => wizardRef.current?.hasChanges() ?? false,
    onOpenChange: () => {
      backToList()
      if (afterLeaving.current) setPlace(afterLeaving.current)
    },
  })
  const leaveWizard = (to: PanelPlace | null) => {
    afterLeaving.current = to
    leaving.onOpenChange(false)
  }

  const address = useSearchParams().toString()
  useLayoutEffect(() => {
    const next = readPlaceFromUrl()
    setPlace((shown) => (samePlace(shown, next) ? shown : next))
  }, [address])

  const closeFormWhenHidden = useCallback(() => () => {
    if (!wizardRef.current?.hasChanges()) backToList()
  }, [backToList])
  useLayoutEffect(closeFormWhenHidden, [closeFormWhenHidden])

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
        setJobs((prev) => prev.map((row) => (row.id === job.id ? { ...row, lastRunAt: run.createdAt, lastRun: run } : row)))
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

  const markChanged = useCallback((id: string): number => {
    changes.current += 1
    changedAt.current.set(id, changes.current)
    return changes.current
  }, [])

  const handleSaved = useCallback(
    (saved: Job) => {
      markChanged(saved.id)
      setJobs((prev) => (prev.some((job) => job.id === saved.id) ? prev.map((job) => (job.id === saved.id ? saved : job)) : [saved, ...prev]))
      void load(true)
      backToList()
      go({ taskId: saved.id, runId: null, allRuns: false })
    },
    [load, backToList, go, markChanged],
  )

  const handleJobChanged = useCallback((next: Job) => {
    markChanged(next.id)
    setJobs((prev) => prev.map((job) => (job.id === next.id ? next : job)))
  }, [markChanged])

  const toggleSchedule = useCallback(
    async (job: Job, enabled: boolean) => {
      handleJobChanged({ ...job, enabled })
      const mine = changedAt.current.get(job.id)
      const isLatest = () => changedAt.current.get(job.id) === mine
      const countSaving = (by: number) => saving.current.set(job.id, (saving.current.get(job.id) ?? 0) + by)
      countSaving(1)
      try {
        const saved = await updateJob(projectId, job.id, { enabled })
        if (isLatest()) handleJobChanged(saved)
        capturePosthog('job_enabled_changed', { enabled })
      } catch {
        if (isLatest()) handleJobChanged(job)
        toast.error(tJobs('list.toggleError'))
      } finally {
        countSaving(-1)
      }
    },
    [projectId, handleJobChanged, tJobs],
  )

  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(new Set())
  const remove = useCallback(
    (job: Job) => {
      const restore = () => setRemovedIds((prev) => new Set([...prev].filter((id) => id !== job.id)))
      let undone = false
      const settle = () => {
        window.removeEventListener('pagehide', settle)
        if (undone) return
        undone = true
        deleteJob(projectId, job.id).then(
          () => capturePosthog('job_deleted', { output: job.output }),
          () => {
            restore()
            toast.error(tJobs('deleteDialog.error'))
          },
        )
      }
      window.addEventListener('pagehide', settle)
      setRemovedIds((prev) => new Set([...prev, job.id]))
      go(TASK_LIST_PLACE, 'replace')
      toast(t('pane.deleted', { name: job.name }), {
        action: {
          label: t('pane.undoDelete'),
          onClick: () => {
            undone = true
            restore()
          },
        },
        onAutoClose: settle,
        onDismiss: settle,
      })
    },
    [projectId, go, t, tJobs],
  )

  const saveRunAsTask = useCallback((run: TaskRunView) => {
    setWizardDraft({ name: run.title, prompt: run.goal ?? '' })
    setEditing(null)
    setMode('wizard')
  }, [])

  const pickedRun = place.runId === null ? null : (runs?.find((row) => row.id === place.runId) ?? null)
  const shownTaskId = place.taskId
  const shownTask = shownTaskId === null ? null : (jobs.find((job) => job.id === shownTaskId) ?? null)

  const pickedRunHref = pickedRun ? taskThreadHref(projectId, pickedRun) : null
  const pickedRunTaskId = pickedRun?.taskId ?? null
  useEffect(() => {
    if (pickedRun === null || readPlaceFromUrl().runId === null) return
    if (pickedRunHref) router.replace(pickedRunHref)
    else go({ taskId: pickedRunTaskId, runId: null, allRuns: pickedRunTaskId === null }, 'replace')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedRun?.id, pickedRunHref, pickedRunTaskId])

  const isList = mode === 'list'
  const awaitingTask = place.taskId !== null && shownTask === null && goneTaskId !== place.taskId
  useEffect(() => {
    if (awaitingTask && !firstLoadRef.current) void load(true)
  }, [awaitingTask, place.taskId, load])
  const taskIsGone = place.taskId !== null && shownTask === null && goneTaskId === place.taskId && !loading && !jobsFailed
  useEffect(() => {
    if (!taskIsGone) return
    toast.error(t('detail.goneUnresolved'), { id: 'task-gone' })
    go(TASK_LIST_PLACE, 'replace')
  }, [taskIsGone, t, go])
  const view = shownTask || awaitingTask ? 'task' : place.runId !== null ? 'run' : place.allRuns ? 'runs' : 'board'
  const onBoard = isList && view === 'board'
  const paneRef = useRef<HTMLDivElement>(null)
  const boardScrollRef = useRef(0)
  const viewKey = shownTask ? `task:${shownTask.id}` : view
  const paneKey = isList
    ? viewKey
    : `wizard:${editing?.id ?? 'new'}`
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
  const shownJobs = useMemo(() => jobs.filter((job) => !removedIds.has(job.id)), [jobs, removedIds])

  const runsShown = showsRuns(place)
  useEffect(() => {
    if (runsShown) void loadRuns(generationRef.current)
  }, [runsShown, loadRuns])

  const reload = () => {
    firstLoadRef.current = true
    setLoading(true)
    void load(false)
  }

  const feed = (
    <TaskList
      projectId={projectId}
      tasks={runs ?? []}
      loading={loading || (runs === null && !failed)}
      failed={failed && runs === null}
      filter={filter}
      onFilterChange={setFilter}
      onSaveAsTask={canManageJobs ? saveRunAsTask : undefined}
      onRetry={reload}
    />
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-testid="tasks-panel">
      <AutomationPlaces
        projectId={projectId}
        basePath={basePath}
        pathname={pathname}
        onTasks={() => leaveWizard(TASK_LIST_PLACE)}
      />
      <ProjectSectionActions>
        {isList ? (
          <>
            {canEdit ? (
              <Button size="sm" className="phone:size-11 phone:p-0" onClick={() => askInChat(t('start.message'))} data-testid="tasks-new">
                <Plus className="size-4" aria-hidden />
                <span className="phone:sr-only">{t('create.task')}</span>
              </Button>
            ) : null}
          </>
        ) : (
          <Button size="sm" variant="ghost" className="text-muted-foreground phone:size-11 phone:p-0" onClick={() => leaveWizard(null)} data-testid="wizard-leave">
            <ArrowLeft className="size-4" aria-hidden />
            <span className="phone:sr-only">{tJobs('backToList')}</span>
          </Button>
        )}
      </ProjectSectionActions>

      <div
        ref={paneRef}
        role="region"
        aria-label={shownTask && isList ? shownTask.name : t('places.tasks')}
        tabIndex={-1}
        className={cn('min-h-0 flex-1 overflow-y-auto', !isList && 'px-4 pt-4 md:px-6 md:pt-6')}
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
                lastRun={lastRunOf(shownTask)}
                lastGroundedRun={lastGroundedRunOf(shownTask)}
                canManage={mayManage(shownTask)}
                canPin={canManageJobs}
                onChanged={handleJobChanged}
                onToggle={(job, enabled) => void toggleSchedule(job, enabled)}
                onDelete={remove}
                onChangeInChat={(job) => askInChat(t('start.change', { name: job.name }))}
                onEdit={openEdit}
                onRan={() => void load(true)}
                onBack={() => go(TASK_LIST_PLACE)}
              />
            ) : awaitingTask ? (
              <TaskPageSkeleton />
            ) : view === 'run' ? (
              <RunLinkNotice
                resolving={loading || (runs === null && !failed) || pickedRun !== null}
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
                  {t('places.label')}
                </Button>
                <h2 className="text-page-title">{t('board.allRuns')}</h2>
                {feed}
              </div>
            ) : (
              <>
                <TaskBoard
                  projectId={projectId}
                  tasks={shownJobs}
                  loading={loading}
                  failed={jobsFailed}
                  onRetry={reload}
                  mayManage={mayManage}
                  startingIds={startingIds}
                  onSelect={openTask}
                  onRun={(job) => void rerunFromList(job)}
                  onToggle={(job, enabled) => void toggleSchedule(job, enabled)}
                />
                {canEdit && (loading ? <SuggestionsSkeleton /> : <Suggestions onPick={askInChat} />)}
                {!loading && (
                  <div className="arrives listing-container px-4 pb-8 pt-6 md:px-8">
                    <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => go({ taskId: null, runId: null, allRuns: true })} data-testid="task-board-runs">
                      {t('board.allRuns')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <ScheduleWizard
            ref={wizardRef}
            projectId={projectId}
            job={editing}
            draft={wizardDraft}
            onSaved={handleSaved}
            onCancel={backToList}
          />
        )}
      </div>
      {leaving.question}
    </div>
  )
}
