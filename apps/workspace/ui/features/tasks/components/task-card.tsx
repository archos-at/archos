'use client'

import type { JSX } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  CheckCircle2,
  CircleDot,
  FileText,
  MessageSquare,
  XCircle,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { Chip } from '@/components/ui/chip'
import { RaisedCard, RaisedCardBody, RaisedCardFooter } from '@/components/ui/raised-card'
import { Spinner } from '@/components/ui/spinner'
import { RunBlockLine } from '@/features/runs/components/RunBlockLine'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { useHydrated } from '@/hooks/use-hydrated'
import { OFFICE_TIME_ZONE, formatAbsoluteTime, formatRelativeTime } from '@/lib/format'
import type { TaskRunStatus } from '@/lib/tasks/task-vocabulary'
import { cn } from '@/lib/utils'
import { runProblem } from '../lib/run-problem'
import { isActiveTask, taskResultTarget, type TaskRunView } from '../lib/task-view'

const STATUS_TONE: Record<TaskRunStatus, 'muted' | 'destructive' | 'warning'> = {
  queued: 'muted',
  running: 'muted',
  succeeded: 'muted',
  failed: 'destructive',
  interrupted: 'warning',
  skipped: 'muted',
  error: 'destructive',
}

const STATUS_SWATCH: Record<TaskRunStatus, string> = {
  queued: 'bg-border',
  running: 'bg-border',
  succeeded: 'bg-border',
  failed: 'bg-danger',
  interrupted: 'bg-warning',
  skipped: 'bg-border',
  error: 'bg-danger',
}

const REVIEW_ICON: Record<'accepted' | 'rejected', LucideIcon> = {
  accepted: CheckCircle2,
  rejected: XCircle,
}

const RESULT_ICON: Record<'document' | 'conversation', LucideIcon> = {
  document: FileText,
  conversation: MessageSquare,
}

export interface TaskCardProps {
  projectId: string
  task: TaskRunView
  onSelect: (task: TaskRunView) => void
}

const ABSOLUTE_AFTER_MS = 24 * 60 * 60 * 1000

export function cardTimeLabel(iso: string, locale: string, now: number = Date.now()): string {
  const at = new Date(iso).getTime()
  if (Number.isNaN(at) || now - at <= ABSOLUTE_AFTER_MS) return formatRelativeTime(iso, locale, now)
  return formatAbsoluteTime(iso, locale, OFFICE_TIME_ZONE)
}

export function TaskCard({ projectId, task, onSelect }: TaskCardProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const ReviewIcon = task.review ? REVIEW_ICON[task.review] : null
  const result = taskResultTarget(projectId, task)
  const ResultIcon = result ? RESULT_ICON[result.kind] : null
  const active = isActiveTask(task)
  const unreviewed = task.status === 'succeeded' && task.review === null

  const hydrated = useHydrated()
  const when = hydrated ? cardTimeLabel(task.createdAt, locale) : formatAbsoluteTime(task.createdAt, locale, OFFICE_TIME_ZONE)
  const open = (): void => onSelect(task)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    open()
  }
  const stop = (event: MouseEvent): void => event.stopPropagation()

  return (
    <RaisedCard interactive>
      <div
        role="button"
        data-testid="task-card"
        tabIndex={0}
        onClick={open}
        onKeyDown={onKeyDown}
        aria-label={t('card.openAria', { title: task.title })}
        className="focus-visible:ring-ring/60 flex h-full min-w-0 flex-col rounded-lg outline-none focus-visible:ring-2"
      >
        <RaisedCardBody className="flex flex-1 flex-col gap-2">
          <div className="flex min-w-0 flex-1 gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <span
                  aria-hidden
                  data-testid="task-card-swatch"
                  className={cn(
                    'mt-1 size-2.5 shrink-0 rounded-[3px]',
                    STATUS_SWATCH[task.status],
                  )}
                />
                {/* Two lines at most, and a long unbroken word (a pasted path,
                    a file name) wraps instead of pushing the card wider: a
                    title is the card's subject, not the whole of it. The
                    detail sheet shows it in full. */}
                <h3 className="text-foreground line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-snug [overflow-wrap:anywhere]">
                  {task.title}
                </h3>
                {unreviewed && (
                  <>
                    <span
                      className="bg-primary pointer-coarse:hidden mt-1.5 size-2 shrink-0 rounded-full"
                      title={t('card.unreviewed')}
                      data-testid="task-card-unreviewed"
                    >
                      <span className="sr-only">{t('card.unreviewed')}</span>
                    </span>
                    {/* The dot's words live in a `title`, which a touch screen
                        never shows: on a finger-driven device the open loop is
                        said out loud, in the same ink as the dot. */}
                    <Chip
                      size="sm"
                      variant="default"
                      className="pointer-coarse:inline-flex hidden shrink-0"
                      data-testid="task-card-to-review"
                    >
                      {t('card.toReview')}
                    </Chip>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* The status chip yields to the run line when there is one.
                    Both say the state, in two different sets of words —
                    `succeeded` beside „Fertig" — and two adjacent labels for
                    one fact stop reading as one fact. The line wins because it
                    is the shared organism the thread also composes; the chip is
                    this card's private vocabulary. It stays for a row with no
                    run, where the swatch would otherwise be the ONLY carrier
                    of the status and colour never travels alone. */}
                {!task.runSummary && (
                  <Chip size="sm" variant={STATUS_TONE[task.status]} data-testid="task-status">
                    {active ? <Spinner size="sm" aria-hidden /> : <CircleDot aria-hidden />}
                    {t(`status.${task.status}`)}
                  </Chip>
                )}
                <Chip size="sm" variant="outline" data-testid="task-kind">
                  {t(`kind.${task.kind}`)}
                </Chip>
                {ReviewIcon && task.review && (
                  <Chip
                    size="sm"
                    variant={task.review === 'accepted' ? 'success' : 'destructive'}
                    data-testid="task-review"
                  >
                    <ReviewIcon aria-hidden />
                    {t(`review.${task.review}`)}
                  </Chip>
                )}
              </div>

              {/* The run, as the block's header reduced to one line: the same
                  glyph, the same status word and the same tallies the thread
                  shows, off the run's ledger (ADR-0062), so the index row and
                  the block cannot disagree about the run they both describe.
                  Without the title (the heading above IS the title) and
                  without the trailing link (the card IS the link: it opens the
                  drawer, which renders the whole block); a finished row dates
                  the line by when it finished. Compact — the card is about the
                  task, and the block is where the run is read. */}
              {task.runSummary && (
                <RunBlockLine
                  ledger={null}
                  status={task.runSummary.status}
                  tallies={task.runSummary}
                  at={active ? undefined : (task.finishedAt ?? undefined)}
                  className="min-h-0 text-xs"
                />
              )}

              {/* The requester's own sentence, clamped: in a column of cards an
                  unclamped goal sets the height of the whole list. A scheduled
                  run has none — its title IS the schedule's name — and an empty
                  line is better than the compiled prompt. */}
              {task.goal && (
                <p className="text-muted-foreground line-clamp-2 text-sm leading-relaxed">
                  {task.goal}
                </p>
              )}

              {/* What a reviewer said when they sent it back. The words are
                  theirs and are never paraphrased: the next run reads exactly
                  this string. */}
              {task.review === 'rejected' && task.reviewReason && (
                <p
                  className="text-muted-foreground line-clamp-2 text-sm leading-relaxed"
                  data-testid="task-review-reason"
                >
                  {task.reviewReason}
                </p>
              )}

              {/* The sanitized reason on a failure. `error` is a submission that
                  never reached the agent, `failed` one that did and came back
                  broken; both owe the reader the why. */}
              {(task.status === 'failed' || task.status === 'error') && (
                <p className="text-error line-clamp-2 text-sm leading-relaxed" data-testid="task-error">
                  {t(runProblem(task).copyKey)}
                </p>
              )}
            </div>
          </div>
        </RaisedCardBody>

        {/* The tray beneath the sheet: who asked, when, and the one way to the
            result. Quiet, temporal, secondary — the same role `size · time`
            plays on a file card. No divider: the surface change IS the
            separation. */}
        <RaisedCardFooter>
          <span
            className="min-w-0 truncate"
            title={formatAbsoluteTime(task.createdAt, locale, OFFICE_TIME_ZONE)}
          >
            {task.requesterName
              ? t('meta.byOn', { name: task.requesterName, when })
              : t('meta.on', { when })}
          </span>
          {result && ResultIcon && (
            <Link
              href={result.href}
              onClick={stop}
              className="text-primary touch-target ml-auto inline-flex shrink-0 items-center gap-1 font-medium hover:underline"
              data-testid="task-card-result"
            >
              <ResultIcon aria-hidden className="size-3.5" />
              {t(`result.${result.kind}`)}
              <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          )}
        </RaisedCardFooter>
      </div>
    </RaisedCard>
  )
}
