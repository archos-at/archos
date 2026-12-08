'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, RotateCcw, XCircle } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatAbsoluteTime, formatDate, formatShortDay, localCalendarDay } from '@/lib/format'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import type { GroundingSnapshot, TaskGroundingView } from '@/lib/tasks/grounding'
import type { TaskRunView } from '@/lib/tasks/task-wire'
import type { TaskRunStatus } from '@/lib/tasks/task-vocabulary'
import { listJobRuns } from '@/adapters/api/jobs-client'
import { taskThreadHref } from '../lib/task-view'
import { groundingChange, latestVersionDate, newerSinceRun, type GroundingChange, type NewerDocument } from '../lib/grounding-diff'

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

  const anyActive = runs?.some((run) => isActiveTaskRunStatus(run.status)) ?? false
  useEffect(() => {
    if (!anyActive) return
    const timer = setTimeout(() => load(true), ACTIVE_POLL_MS)
    return () => clearTimeout(timer)
  }, [anyActive, runs, load])

  if (failed) return <LoadError title={t('runs.loadError')} onRetry={() => load(false)} />
  if (runs === null) {
    return (
      <div className="bg-sheet rounded-lg shadow-sm" aria-hidden="true">
        {[0, 1, 2].map((row) => (
          <div key={row} className="border-hairline flex h-14 items-center gap-4 border-b px-3 last:border-b-0">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3.5 flex-1" />
          </div>
        ))}
      </div>
    )
  }
  if (runs.length === 0) return <p className="text-meta text-muted-foreground">{t('runs.empty')}</p>

  return (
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
  const link = taskThreadHref(projectId, run)
  const [open, setOpen] = useState(false)
  const grounding = run.grounding ?? null
  const pinnedDay = grounding?.pinnedFrom ? formatShortDay(localCalendarDay(new Date(grounding.pinnedFrom.runAt)), locale) : null

  return (
    <li
      className={cn('border-hairline group border-b last:border-b-0', open && 'bg-desk')}
      data-testid="run-ledger-row"
      data-status={run.status}
    >
      <div className="flex h-14 items-center gap-4 px-3 text-sm">
        {link ? (
          <Link href={link} className="w-28 shrink-0 tabular-nums underline-offset-4 hover:underline" title={t('runs.open')}>
            <time dateTime={run.createdAt}>{when}</time>
          </Link>
        ) : (
          <time dateTime={run.createdAt} className="w-28 shrink-0 tabular-nums">
            {when}
          </time>
        )}
        <span className="text-meta text-muted-foreground hidden @2xl/runs:block w-24 shrink-0 truncate">
          {run.requesterName ?? ''}
        </span>
        <span className="text-meta text-muted-foreground flex min-w-0 flex-1 items-center gap-2" data-testid="run-ledger-basis">
          {grounding && grounding.documents.length > 0 ? (
            <button
              type="button"
              className="hover:text-foreground inline-flex min-w-0 items-center gap-1 text-left"
              aria-expanded={open}
              aria-label={t('runs.filesLabel', { when })}
              onClick={() => setOpen((value) => !value)}
              data-testid="run-ledger-files-toggle"
            >
              <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden />
              <span className="truncate" title={basisLine(t, grounding, locale)}>{basisLine(t, grounding, locale)}</span>
            </button>
          ) : (
            <span className="truncate">{basisLine(t, grounding, locale)}</span>
          )}
          {pinnedDay && (
            <span
              className="bg-desk text-meta text-muted-foreground inline-flex h-5 shrink-0 items-center rounded-full px-2"
              title={t('runs.pinnedTitle', { date: pinnedDay })}
              data-testid="run-ledger-pinned"
            >
              {t('runs.pinned', { date: pinnedDay })}
            </span>
          )}
        </span>
        <RunVerdict status={run.status} />
        <span
          className="text-meta text-muted-foreground hidden @lg/runs:block w-44 shrink-0 truncate"
          title={changeLine(t, change, run.grounding ?? null)}
          data-testid="run-ledger-change"
        >
          {changeLine(t, change, run.grounding ?? null)}
        </span>
        <span className="flex w-28 shrink-0 items-center justify-end">
          {canRepeat && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className={cn(
                'focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100',
                open ? 'opacity-100' : 'opacity-0',
              )}
              aria-label={t('runs.repeatLabel', { when })}
              onClick={() => onRepeat(run)}
              data-testid="run-ledger-repeat"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              {t('runs.repeat')}
            </Button>
          )}
        </span>
      </div>
      {open && grounding && (
        <ul className="text-meta text-muted-foreground -mt-2 flex flex-col gap-1 pb-3 pl-[9.875rem] pr-3 @2xl/runs:pl-[16.875rem]" data-testid="run-ledger-files">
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
        </ul>
      )}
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

function basisLine(t: T, grounding: GroundingSnapshot | null, locale: string): string {
  if (!grounding) return t('runs.noBasis')
  const asOf = latestVersionDate(grounding)
  const files = asOf
    ? t('runs.basisLine', { count: grounding.documents.length, date: formatDate(asOf, locale) })
    : t('grounding.documentCount', { count: grounding.documents.length })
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
