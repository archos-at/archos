'use client'

import type { JSX, Ref } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useHeightGlide } from '@/components/motion/height-glide'
import { AnimatePresence, motion, motionQuick, useMotionToken } from '@/components/motion'
import { PresentRows } from '@/components/motion/presence-list'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatAbsoluteTime, formatMomentNamingToday, formatShortDay, localCalendarDay } from '@/lib/format'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import type { GroundingSnapshot, GroundingSnapshotView, TaskGroundingView } from '@/lib/tasks/grounding'
import { TASK_PAGE_MAX_LIMIT, type TaskRunView } from '@/lib/tasks/task-wire'
import { listJobRuns, stopRun } from '@/adapters/api/jobs-client'
import { HiddenBasis } from './hidden-basis'
import { chatlessRunProblem } from '../lib/run-problem'
import { taskThreadHref } from '../lib/task-view'
import { runOutcome } from '../lib/run-outcome'
import { RunDot } from './run-state'
import { groundingChange, latestGrounded, newerSinceRun, versionsAsOf, type GroundingChange, type NewerDocument } from '../lib/grounding-diff'

const RUN_LIMIT = 20
const ACTIVE_POLL_MS = 10_000
const FRESH_POLL_MS = 2_500
const FRESH_FOR_MS = 60_000
const isFresh = (run: TaskRunView): boolean => Date.now() - Date.parse(run.createdAt) < FRESH_FOR_MS

interface LedgerPage {
  runs: TaskRunView[]
  shown: number
  olderUnread: boolean
}

/** Reads all rows shown in one go, so that statuses, order and the place where older ones begin always fit each other. One row more is read to compare the last with. */
async function readLedger(projectId: string, taskId: string, shown: number): Promise<LedgerPage> {
  const byId = new Map<string, TaskRunView>()
  let cursor: string | null = null
  do {
    const page: Awaited<ReturnType<typeof listJobRuns>> = await listJobRuns(projectId, taskId, {
      limit: Math.min(shown + 1 - byId.size, TASK_PAGE_MAX_LIMIT),
      ...(cursor ? { cursor } : {}),
    })
    for (const run of page.runs) byId.set(run.id, run)
    cursor = page.nextCursor
  } while (cursor && byId.size <= shown)
  return { runs: [...byId.values()], shown, olderUnread: cursor !== null }
}

interface RunLedgerProps {
  projectId: string
  taskId: string
  refreshToken: number
  current: TaskGroundingView | null
  canManage: boolean
  onRepeat: (run: TaskRunView) => void
  onLoaded?: (runs: TaskRunView[]) => void
  latestKnown: TaskRunView | null
  neverRan?: boolean
}

export function RunLedger({ projectId, taskId, refreshToken, current, canManage, onRepeat, onLoaded, latestKnown, neverRan = false }: RunLedgerProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [page, setPage] = useState<LedgerPage | null>(null)
  const [failed, setFailed] = useState(false)
  const [missedPolls, setMissedPolls] = useState(0)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const wanted = useRef(RUN_LIMIT)
  const latestRead = useRef(0)

  const pageRef = useRef(page)
  pageRef.current = page
  const runs = page?.runs ?? null

  const read = useCallback(async (): Promise<boolean> => {
    const mine = ++latestRead.current
    const isLatest = () => latestRead.current === mine
    try {
      const next = await readLedger(projectId, taskId, wanted.current)
      if (!isLatest()) return true
      setPage(next)
      onLoaded?.(next.runs)
    } catch {
      if (isLatest()) return false
    } finally {
      if (isLatest()) setLoadingOlder(false)
    }
    return true
  }, [projectId, taskId, onLoaded])

  const load = useCallback(
    async (quiet: boolean) => {
      if (!quiet) {
        wanted.current = RUN_LIMIT
        setPage(null)
        setFailed(false)
      }
      if (await read()) return
      if (quiet) setMissedPolls((count) => count + 1)
      else setFailed(true)
    },
    [read],
  )

  useEffect(() => void load(pageRef.current !== null), [load, refreshToken])

  const showOlder = async () => {
    const before = wanted.current
    wanted.current = before + RUN_LIMIT
    setLoadingOlder(true)
    if (await read()) return
    wanted.current = before
    toast.error(t('runs.loadError'))
  }

  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set())
  const asked = useRef(new Set<string>())
  const stop = async (run: TaskRunView) => {
    if (asked.current.has(run.id)) return
    asked.current.add(run.id)
    setStopping(new Set(asked.current))
    try {
      await stopRun(projectId, run.id)
      await load(true)
    } catch {
      asked.current.delete(run.id)
      setStopping(new Set(asked.current))
      toast.error(t('runs.stopError'))
    }
  }

  const frameRef = useRef<HTMLDivElement>(null)
  const stateKey = failed ? 'failed' : runs === null ? 'loading' : runs.length === 0 ? 'empty' : 'ready'
  useSwapFade(frameRef, stateKey)
  useHeightGlide(frameRef, stateKey === 'empty')

  const anyActive = runs?.some((run) => isActiveTaskRunStatus(run.status)) ?? false
  useEffect(() => {
    if (!anyActive) return
    const fresh = runs?.some((run) => isActiveTaskRunStatus(run.status) && isFresh(run))
    const timer = setTimeout(() => void load(true), fresh ? FRESH_POLL_MS : ACTIVE_POLL_MS)
    return () => clearTimeout(timer)
  }, [anyActive, runs, missedPolls, load])

  useEffect(() => {
    const known = pageRef.current?.runs
    if (latestKnown && known && !known.some((run) => run.id === latestKnown.id)) void load(true)
  }, [latestKnown, load])

  if (failed) return <div ref={frameRef}><LoadError title={t('runs.loadError')} onRetry={() => void load(false)} /></div>
  if (page === null && neverRan) {
    return <div ref={frameRef}><p className="text-meta invisible" aria-hidden="true">{t('runs.empty')}</p></div>
  }
  if (page === null) {
    return (
      <div ref={frameRef}>
        <div className="bg-sheet rounded-lg shadow-sm" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className="border-hairline flex h-18 items-center gap-4 border-b px-4 last:border-b-0">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 flex-1" />
            </div>
          ))}
        </div>
      </div>
    )
  }
  if (page.runs.length === 0) return <div ref={frameRef}><p className="text-meta text-muted-foreground">{t('runs.empty')}</p></div>

  return (
    <div ref={frameRef}>
      <ul className="@container/runs bg-sheet overflow-hidden rounded-lg shadow-sm" data-testid="run-ledger">
        <PresentRows>
        {page.runs.slice(0, page.shown).map((run, index) => (
          <RunRow
            key={run.id}
            projectId={projectId}
            run={run}
            change={changeSince(page.runs, index, page.olderUnread)}
            newer={newerSinceRun(current, run.grounding ?? null)}
            canRepeat={canManage && run.grounding != null && !isActiveTaskRunStatus(run.status)}
            onRepeat={onRepeat}
            canStop={canManage && isActiveTaskRunStatus(run.status)}
            stopping={stopping.has(run.id)}
            onStop={() => void stop(run)}
          />
        ))}
        </PresentRows>
      </ul>
      {(page.runs.length > page.shown || page.olderUnread) && (
        <Button type="button" size="sm" variant="secondary" className="mt-3" loading={loadingOlder} onClick={() => void showOlder()} data-testid="run-ledger-older">
          {t('runs.older')}
        </Button>
      )}
    </div>
  )
}

/** Null when the run to compare with lies further back than the rows that were loaded. */
function changeSince(runs: readonly TaskRunView[], index: number, olderExist: boolean): GroundingChange | null {
  const before = latestGrounded(runs.slice(index + 1))?.grounding ?? null
  if (!before && olderExist) return null
  return groundingChange(before, runs[index].grounding ?? null)
}

function RunRow({
  ref,
  projectId,
  run,
  change,
  newer,
  canRepeat,
  onRepeat,
  canStop,
  stopping,
  onStop,
}: {
  ref?: Ref<HTMLLIElement>
  projectId: string
  run: TaskRunView
  change: GroundingChange | null
  newer: NewerDocument[]
  canRepeat: boolean
  onRepeat: (run: TaskRunView) => void
  canStop: boolean
  stopping: boolean
  onStop: () => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const when = formatAbsoluteTime(run.createdAt, locale)
  const shownWhen = formatMomentNamingToday(run.createdAt, locale)
  const [open, setOpen] = useState(false)
  const chatHref = taskThreadHref(projectId, run)
  const problem = chatlessRunProblem(run)
  const outcome = runOutcome(run)
  const grounding = run.grounding ?? null
  const hidden = grounding?.hiddenDocuments ?? 0
  const asOfDay = formatShortDay(localCalendarDay(new Date(versionsAsOf(run))), locale)
  const pinned = grounding?.pinnedFrom != null
  const fade = useMotionToken(motionQuick)
  const [stopStands, setStopStands] = useState(canStop)
  if (canStop && !stopStands) setStopStands(true)
  const filesRef = useRef<HTMLDivElement>(null)
  const filesKey = grounding ? (open ? 'open' : 'closed') : 'none'
  useHeightGlide(filesRef, open)
  useSwapFade(filesRef, filesKey)

  return (
    <li
      ref={ref}
      className={cn(
        'border-hairline group relative border-b transition-colors duration-snap ease-out last:border-b-0 motion-reduce:transition-none',
        chatHref && 'hover:bg-hover',
        open && 'bg-desk hover:bg-desk',
      )}
      data-testid="run-ledger-row"
      data-status={run.status}
      data-pinned={pinned || undefined}
    >
      <div className="flex min-h-18 items-center gap-4 px-4 py-2.5 text-sm">
        <RunDot run={run} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {chatHref ? (
            <Link
              href={chatHref}
              className="text-name tabular-nums after:absolute after:inset-0"
              title={t('runs.open')}
              aria-label={t('runs.openLabel', { when })}
              data-testid="run-ledger-open"
            >
              <time dateTime={run.createdAt} className="inline-block whitespace-nowrap first-letter:uppercase">{shownWhen}</time>
            </Link>
          ) : (
            <time dateTime={run.createdAt} className="text-name inline-block whitespace-nowrap tabular-nums first-letter:uppercase">{shownWhen}</time>
          )}
          {(problem || grounding) && (
            <span className="text-meta text-muted-foreground flex min-w-0 items-center" data-testid="run-ledger-basis">
              {problem ? (
                <span data-testid="run-ledger-problem">{t(problem.copyKey)}</span>
              ) : grounding && grounding.documents.length + hidden > 0 ? (
                <button
                  type="button"
                  className="touch-target hover:text-foreground relative z-10 inline-flex min-w-0 items-center gap-1 py-1 text-left"
                  aria-expanded={open}
                  aria-label={t('runs.filesLabel', { when })}
                  onClick={() => setOpen((value) => !value)}
                  data-testid="run-ledger-files-toggle"
                >
                  <span className="truncate" title={pinned ? t('runs.pinnedTitle', { date: asOfDay }) : undefined}>
                    <BasisLine t={t} grounding={grounding} asOfDay={asOfDay} />
                  </span>
                  <ChevronDown className={cn('size-3.5 shrink-0 transition-transform duration-snap ease-out motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
                </button>
              ) : (
                grounding && <span className="truncate"><BasisLine t={t} grounding={grounding} asOfDay={asOfDay} /></span>
              )}
            </span>
          )}
        </span>
        {canRepeat && !stopStands && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={cn(
              'text-muted-foreground hover:text-foreground relative z-10 size-8 shrink-0 transition-opacity duration-quick ease-out starting:opacity-0! motion-reduce:transition-none',
              'group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
              open ? 'opacity-100' : 'opacity-0',
            )}
            aria-label={t('runs.againLabel', { when })}
            title={t('runs.again')}
            onClick={() => onRepeat(run)}
            data-testid="run-ledger-repeat"
          >
            <RotateCcw className="size-4" aria-hidden />
          </Button>
        )}
        <AnimatePresence initial={false} onExitComplete={() => setStopStands(false)}>
          {canStop && (
            <motion.span
              key="stop"
              className="relative z-10 flex shrink-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={fade}
            >
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={stopping}
                aria-label={t('runs.stopLabel', { when })}
                onClick={onStop}
                data-testid="run-ledger-stop"
              >
                {t('runs.stop')}
              </Button>
            </motion.span>
          )}
        </AnimatePresence>
        <span className={cn('text-meta shrink-0 text-right transition-opacity duration-quick ease-out motion-reduce:transition-none @md/runs:min-w-20', stopStands && '@max-md/runs:sr-only @max-md/runs:opacity-0')} data-testid="run-ledger-verdict" data-outcome={outcome}>
          {t(`status.${outcome}`)}
        </span>
        <ChevronRight className={cn('text-muted-foreground size-4 shrink-0', !chatHref && 'invisible')} aria-hidden />
      </div>
      <div ref={filesRef}>
        {open && grounding && (
          <ul className="text-meta text-muted-foreground flex flex-col gap-1 px-4 pb-3 pl-10" data-testid="run-ledger-files">
            <li data-testid="run-ledger-change">
              {pinned ? t('runs.pinnedTitle', { date: asOfDay }) : changeLine(t, change, grounding)}
            </li>
            {grounding.documents.map((doc) => {
              const moved = newer.find((entry) => entry.documentId === doc.documentId)
              return (
                <li key={doc.documentId} data-testid="run-ledger-file">
                  <span className="text-foreground">{doc.name}</span>
                  {doc.versionLabel ? ` · ${doc.versionLabel}` : ''}
                  {moved && (
                    <span data-testid="run-ledger-file-newer">
                      {' · '}
                      {moved.versionLabel ? t('runs.newerMark', { label: moved.versionLabel }) : t('runs.newerMarkUnlabelled')}
                    </span>
                  )}
                </li>
              )
            })}
            {hidden > 0 && <li><HiddenBasis count={hidden} /></li>}
          </ul>
        )}
      </div>
    </li>
  )
}

type T = Translator

function BasisLine({ t, grounding, asOfDay }: { t: T; grounding: GroundingSnapshotView; asOfDay: string }): JSX.Element {
  const count = grounding.documents.length + (grounding.hiddenDocuments ?? 0)
  const files = t('grounding.documentCount', { count })
  const guidelines = grounding.guidelines.map((guideline) => guideline.label).join(', ') || t('runs.noGuideline')
  return (
    <>
      <span className="@md/runs:hidden">{files}</span>
      <span className="@max-md/runs:hidden">{`${count > 0 ? t('runs.basisLine', { count, date: asOfDay }) : files} · ${guidelines}`}</span>
    </>
  )
}

function changeLine(t: T, change: GroundingChange | null, grounding: GroundingSnapshot | null): string {
  if (!grounding || !change) return '–'
  if (change.first) return t('runs.first')
  if (change.same) return t('runs.same')
  const parts: string[] = []
  if (change.newer.length > 0) parts.push(t('runs.newer', { count: change.newer.length }))
  if (change.added.length > 0) parts.push(t('runs.added', { count: change.added.length }))
  if (change.removed.length > 0) parts.push(t('runs.removed', { count: change.removed.length }))
  if (change.guidelinesAdded.length + change.guidelinesRemoved.length > 0) parts.push(t('runs.guidelines'))
  return parts.join(', ') || t('runs.changed')
}
