'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import Link from 'next/link'
import { FileText, MessagesSquare } from 'lucide-react'

import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatAbsoluteTime, formatShortDay, localCalendarDay } from '@/lib/format'
import { isBrokenRunStatus } from '@/lib/tasks/run-display'
import { stripCardMarkers } from '@/lib/text/card-markers'
import { RunBlock } from '@/features/runs/components/RunBlock'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { HiddenBasis } from './hidden-basis'
import { useTaskRun, type RunReport } from '../hooks/use-task-run'
import { runProblem } from '../lib/run-problem'
import { versionsAsOf } from '../lib/grounding-diff'
import { isActiveTask, taskResultTarget, taskThreadHref, type TaskRunView } from '../lib/task-view'
import { RunState } from './run-state'

interface RunResultProps {
  projectId: string
  run: TaskRunView
  label: string
  onShowLatest?: () => void
}

export function RunResult({ projectId, run, label, onShowLatest }: RunResultProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const active = isActiveTask(run)
  const revision = active
    ? `${run.status}:${run.runSummary?.status ?? ''}:${run.runSummary?.rounds ?? 0}`
    : 'settled'
  const { ledger, report, loading, failed } = useTaskRun({
    projectId,
    runId: run.runMessageId ? run.id : null,
    revision,
  })
  const when = formatAbsoluteTime(run.createdAt, locale)
  const target = taskResultTarget(projectId, run)
  const threadHref = taskThreadHref(projectId, run)
  const hasRead = Boolean(run.grounding && run.grounding.documents.length + run.grounding.guidelines.length + (run.grounding.hiddenDocuments ?? 0) > 0)

  return (
    <section
      className="flex flex-col gap-2.5"
      aria-label={t('detail.result')}
      data-testid="run-result"
      data-run-id={run.id}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <SectionLabel as="h3">{label}</SectionLabel>
        <RunState status={run.status} when={when} testId="run-result-state" />
        {run.requesterName && <span className="text-meta text-muted-foreground">{run.requesterName}</span>}
        {onShowLatest && (
          <Button type="button" variant="inline" className="text-meta" onClick={onShowLatest} data-testid="run-result-latest">
            {t('result.showLatest')}
          </Button>
        )}
      </div>

      <div className="bg-sheet flex flex-col gap-4 rounded-lg p-4 shadow-sm md:p-6">
        <ResultBody run={run} report={report} loading={loading} failed={failed} hasLedger={ledger !== null} />
        <AnimatePresence initial={false}>
          {hasRead && (
            <HeightArrival key="read" className="gap-1.5" testId="run-result-read">
              <ReadVersions run={run} />
            </HeightArrival>
          )}
        </AnimatePresence>
        {(target?.kind === 'document' || threadHref) && (
          <div className="flex flex-wrap gap-2" data-testid="run-result-actions">
            {target?.kind === 'document' && (
              <Button asChild size="sm" variant="secondary" data-testid="run-result-open">
                <Link href={target.href}>
                  <FileText aria-hidden />
                  {t('result.openReport')}
                </Link>
              </Button>
            )}
            {threadHref && (
              <Button asChild size="sm" variant="secondary" data-testid="run-result-thread">
                <Link href={threadHref}>
                  <MessagesSquare aria-hidden />
                  {t('result.askInChat')}
                </Link>
              </Button>
            )}
          </div>
        )}
      </div>

      <AnimatePresence initial={false}>
        {ledger && (
          <HeightArrival key="run-block">
            <RunBlock
              ledger={ledger}
              title={run.title}
              projectId={null}
              reportShownAbove
              review={run.review ? { decision: run.review, reason: run.reviewReason } : null}
            />
          </HeightArrival>
        )}
      </AnimatePresence>
    </section>
  )
}

function ResultBody({
  run,
  report,
  loading,
  failed,
  hasLedger,
}: {
  run: TaskRunView
  report: RunReport | null
  loading: boolean
  failed: boolean
  hasLedger: boolean
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const text = report?.text ? stripCardMarkers(report.text) : ''
  const frameRef = useRef<HTMLDivElement>(null)
  const stateKey = isActiveTask(run)
    ? 'running'
    : isBrokenRunStatus(run.status) || run.status === 'skipped'
      ? `failed:${run.status}`
      : text
        ? `report:${report?.truncated ? 'truncated' : 'full'}`
        : loading && report === null
          ? 'loading'
          : failed
            ? 'unavailable'
            : 'empty'
  useSwapFade(frameRef, stateKey)
  useHeightGlide(frameRef, stateKey)

  let body: JSX.Element
  if (isActiveTask(run)) {
    body = (
      <p className="text-muted-foreground text-sm" data-testid="run-result-running">
        {t('result.running')}
      </p>
    )
  } else if (isBrokenRunStatus(run.status) || run.status === 'skipped') {
    const problem = runProblem(run)
    body = (
      <div className="flex flex-col gap-2">
        <p className="text-sm" data-testid="run-result-failed">
          {t(problem.copyKey)}
        </p>
        {problem.technical && (
          <details className="text-muted-foreground text-xs">
            <summary className="cursor-pointer">{t('result.technical')}</summary>
            <p className="mt-1 break-words" data-testid="run-result-error">
              {problem.technical}
            </p>
          </details>
        )}
      </div>
    )
  } else if (text) {
    body = (
      <div className="flex flex-col gap-3" data-testid="run-result-report">
        <MarkdownRenderer content={text} className="max-w-prose text-sm" />
        {report?.truncated && <p className="text-meta text-muted-foreground">{t('result.truncated')}</p>}
      </div>
    )
  } else if (loading && report === null) {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label={t('result.loading')} data-testid="run-result-loading">
        <Skeleton className="h-3.5 w-4/5" />
        <Skeleton className="h-3.5 w-3/5" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
    )
  } else {
    body = (
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-sm" data-testid={failed ? 'run-result-unavailable' : 'run-result-empty'}>
          {failed ? t('detail.runUnavailable') : t('result.noReport')}
        </p>
        {!hasLedger && run.review === 'rejected' && run.reviewReason && (
          <p className="text-muted-foreground text-sm" data-testid="run-result-review-reason">
            {t('review.rejected')}: {run.reviewReason}
          </p>
        )}
      </div>
    )
  }
  return <div ref={frameRef}>{body}</div>
}

function ReadVersions({ run }: { run: TaskRunView }): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const grounding = run.grounding ?? null
  if (!grounding) return null
  if (grounding.documents.length + grounding.guidelines.length === 0) return <HiddenBasis count={grounding.hiddenDocuments} />
  const asOf = formatShortDay(localCalendarDay(new Date(versionsAsOf(run))), locale)
  return (
    <>
      <span className="text-meta text-muted-foreground">
        {grounding.documents.length > 0 ? t('result.readAsOf', { date: asOf }) : t('result.read')}
      </span>
      <ul className="flex flex-wrap gap-1.5">
        {grounding.documents.map((doc) => (
          <li key={doc.documentId} className="bg-desk text-meta inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2.5" data-testid="run-result-read-file">
            <span className="truncate">{doc.name}</span>
            {doc.versionLabel && <span className="text-muted-foreground shrink-0">· {doc.versionLabel}</span>}
          </li>
        ))}
        {grounding.guidelines.map((guideline) => (
          <li key={`${guideline.kind}:${guideline.id}`} className="bg-desk text-meta text-muted-foreground inline-flex h-6 max-w-full items-center rounded-full px-2.5">
            <span className="truncate">{guideline.label}</span>
          </li>
        ))}
      </ul>
      <HiddenBasis count={grounding.hiddenDocuments} />
    </>
  )
}
