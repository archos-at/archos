'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, RotateCcw, XCircle } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatAbsoluteTime, formatShortDay, localCalendarDay } from '@/lib/format'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import type { GroundingSnapshot, GroundingSnapshotView, TaskGroundingView } from '@/lib/tasks/grounding'
import type { TaskRunView } from '@/lib/tasks/task-wire'
import type { TaskRunStatus } from '@/lib/tasks/task-vocabulary'
import { listJobRuns } from '@/adapters/api/jobs-client'
import { HiddenBasis } from './hidden-basis'
import { chatlessRunProblem } from '../lib/run-problem'
import { taskThreadHref } from '../lib/task-view'
import { groundingChange, newerSinceRun, versionsAsOf, type GroundingChange, type NewerDocument } from '../lib/grounding-diff'

const RUN_LIMIT = 20
const ACTIVE_POLL_MS = 10_000

interface RunLedgerProps {
  projectId: string
  taskId: string
  refreshToken: number
  current: TaskGroundingView | null
  canRepeat: boolean
  onRepeat: (run: TaskRunView) => void
  onLoaded?: (runs: TaskRunView[]) => void
}

export function RunLedger({ projectId, taskId, refreshToken, current, canRepeat, onRepeat, onLoaded }: RunLedgerProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [runs, setRuns] = useState<TaskRunView[] | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(
    (quiet: boolean) => {
      if (!quiet) {
        setRuns(null)
        setFailed(false)
      }
      listJobRuns(projectId, taskId, { limit: RUN_LIMIT })
        .then((rows) => {
          setRuns(rows)
          onLoaded?.(rows)
        })
        .catch(() => {
          if (!quiet) setFailed(true)
        })
    },
    [projectId, taskId, onLoaded],
  )

  useEffect(() => load(false), [load, refreshToken])

  const frameRef = useRef<HTMLDivElement>(null)
  const stateKey = failed ? 'failed' : runs === null ? 'loading' : runs.length === 0 ? 'empty' : 'ready'
  useSwapFade(frameRef, stateKey)
  useHeightGlide(frameRef, stateKey)

  const anyActive = runs?.some((run) => isActiveTaskRunStatus(run.status)) ?? false
  useEffect(() => {
    if (!anyActive) return
    const timer = setTimeout(() => load(true), ACTIVE_POLL_MS)
    return () => clearTimeout(timer)
  }, [anyActive, runs, load])

  if (failed) return <div ref={frameRef}><LoadError title={t('runs.loadError')} onRetry={() => load(false)} /></div>
  if (runs === null) {
    return (
      <div ref={frameRef}>
        <div className="bg-sheet rounded-lg shadow-sm" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className="border-hairline flex h-14 items-center gap-4 border-b px-3 last:border-b-0">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 flex-1" />
            </div>
          ))}
        </div>
      </div>
    )
  }
  if (runs.length === 0) return <div ref={frameRef}><p className="text-meta text-muted-foreground">{t('runs.empty')}</p></div>

  return (
    <div ref={frameRef}>
      <ul className="@container/runs bg-sheet overflow-hidden rounded-lg shadow-sm" data-testid="run-ledger">
        {runs.map((run, index) => (
          <RunRow
            key={run.id}
            projectId={projectId}
            run={run}
            change={groundingChange(runs[index + 1]?.grounding ?? null, run.grounding ?? null)}
            newer={newerSinceRun(current, run.grounding ?? null)}
            canRepeat={canRepeat && run.grounding != null && !isActiveTaskRunStatus(run.status)}
            onRepeat={onRepeat}
          />
        ))}
      </ul>
    </div>
  )
}

function RunRow({
  projectId,
  run,
  change,
  newer,
  canRepeat,
  onRepeat,
}: {
  projectId: string
  run: TaskRunView
  change: GroundingChange
  newer: NewerDocument[]
  canRepeat: boolean
  onRepeat: (run: TaskRunView) => void
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const when = formatAbsoluteTime(run.createdAt, locale)
  const [open, setOpen] = useState(false)
  const chatHref = taskThreadHref(projectId, run)
  const problem = chatlessRunProblem(run)
  const grounding = run.grounding ?? null
  const hidden = grounding?.hiddenDocuments ?? 0
  const asOfDay = formatShortDay(localCalendarDay(new Date(versionsAsOf(run))), locale)
  const pinned = grounding?.pinnedFrom != null
  const filesRef = useRef<HTMLDivElement>(null)
  const filesKey = grounding ? (open ? 'open' : 'closed') : 'none'
  useHeightGlide(filesRef, filesKey)
  useSwapFade(filesRef, filesKey)

  return (
    <li
      className={cn(
        'border-hairline group relative border-b transition-colors duration-snap ease-out last:border-b-0 motion-reduce:transition-none',
        chatHref && 'hover:bg-hover',
        open && 'bg-desk hover:bg-desk',
      )}
      data-testid="run-ledger-row"
      data-status={run.status}
      data-pinned={pinned || undefined}
    >
      <div className="flex h-14 items-center gap-4 px-3 text-sm">
        {chatHref ? (
          <Link
            href={chatHref}
            className="w-28 shrink-0 tabular-nums after:absolute after:inset-0"
            title={t('runs.open')}
            aria-label={t('runs.openLabel', { when })}
            data-testid="run-ledger-open"
          >
            <time dateTime={run.createdAt}>{when}</time>
          </Link>
        ) : (
          <time dateTime={run.createdAt} className="w-28 shrink-0 tabular-nums">{when}</time>
        )}
        <span className="text-meta text-muted-foreground hidden @3xl/runs:block w-24 shrink-0 truncate">
          {run.requesterName ?? ''}
        </span>
        <span className="text-meta text-muted-foreground flex min-w-0 flex-1 items-center gap-2" data-testid="run-ledger-basis">
          {grounding && grounding.documents.length + hidden > 0 ? (
            <button
              type="button"
              className="hover:text-foreground relative z-10 inline-flex min-w-0 items-center gap-1 text-left"
              aria-expanded={open}
              aria-label={t('runs.filesLabel', { when })}
              onClick={() => setOpen((value) => !value)}
              data-testid="run-ledger-files-toggle"
            >
              <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-snap ease-out motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
              <span className="truncate" title={pinned ? t('runs.pinnedTitle', { date: asOfDay }) : undefined}>
                {basisLine(t, grounding, asOfDay)}
              </span>
            </button>
          ) : (
            <span className="truncate">{basisLine(t, grounding, asOfDay)}</span>
          )}
        </span>
        <RunVerdict status={run.status} />
        <span
          className="text-meta text-muted-foreground hidden @2xl/runs:block w-44 shrink-0 truncate"
          title={pinned ? t('runs.pinnedTitle', { date: asOfDay }) : changeLine(t, change, grounding)}
          data-testid="run-ledger-change"
        >
          {pinned ? t('runs.onOlder') : changeLine(t, change, grounding)}
        </span>
        {canRepeat && (
          <span className="relative z-10 flex w-8 shrink-0 justify-end pointer-coarse:w-11">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className={cn(
                'text-muted-foreground hover:text-foreground size-8 transition-opacity duration-quick ease-out motion-reduce:transition-none',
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
          </span>
        )}
      </div>
      {problem && (
        <p className="text-meta text-muted-foreground px-3 pb-3" data-testid="run-ledger-problem">{t(problem.copyKey)}</p>
      )}
      <div ref={filesRef}>
        {open && grounding && (
          <ul className="text-meta text-muted-foreground flex flex-col gap-1 pb-3 pl-[9.875rem] pr-3 @3xl/runs:pl-[16.875rem]" data-testid="run-ledger-files">
            <li className="@2xl/runs:hidden" data-testid="run-ledger-change-inline">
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

function RunVerdict({ status }: { status: TaskRunStatus }): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  if (status === 'succeeded') return null
  const word = t(`status.${status}`)
  if (status === 'failed' || status === 'error') {
    return (
      <span className="text-meta text-error inline-flex shrink-0 items-center gap-1" data-testid="run-ledger-verdict">
        <XCircle className="size-3.5" aria-hidden />
        {word}
      </span>
    )
  }
  if (status === 'skipped') {
    return (
      <span className="text-meta text-warning inline-flex shrink-0 items-center gap-1" data-testid="run-ledger-verdict">
        <AlertTriangle className="size-3.5" aria-hidden />
        {word}
      </span>
    )
  }
  return (
    <span className="text-meta text-muted-foreground inline-flex shrink-0 items-center gap-1" data-testid="run-ledger-verdict">
      {isActiveTaskRunStatus(status) && <Spinner size="sm" aria-hidden />}
      {word}
    </span>
  )
}

type T = Translator

function basisLine(t: T, grounding: GroundingSnapshotView | null, asOfDay: string): string {
  if (!grounding) return t('runs.noBasis')
  const count = grounding.documents.length + (grounding.hiddenDocuments ?? 0)
  const files = count > 0
    ? t('runs.basisLine', { count, date: asOfDay })
    : t('grounding.documentCount', { count: 0 })
  const guidelines = grounding.guidelines.length > 0
    ? grounding.guidelines.map((guideline) => guideline.label).join(', ')
    : t('runs.noGuideline')
  return `${files} · ${guidelines}`
}

function changeLine(t: T, change: GroundingChange, grounding: GroundingSnapshot | null): string {
  if (!grounding) return '–'
  if (change.first) return t('runs.first')
  if (change.same) return t('runs.same')
  const parts: string[] = []
  if (change.newer.length > 0) parts.push(t('runs.newer', { count: change.newer.length }))
  if (change.added.length > 0) parts.push(t('runs.added', { count: change.added.length }))
  if (change.removed.length > 0) parts.push(t('runs.removed', { count: change.removed.length }))
  if (change.guidelinesAdded.length + change.guidelinesRemoved.length > 0) parts.push(t('runs.guidelines'))
  return parts.join(', ') || t('runs.changed')
}
