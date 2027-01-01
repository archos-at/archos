'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import {
  applyRootSortRun,
  cancelRootSortRun,
  fetchRootSortRun,
  fetchRootSortSummary,
  startRootSort,
  undoRootSortRun,
} from '@/lib/filing/root-sort-client'
import type {
  RootSortRunStatus,
  RootSortRunView,
  RootSortShelf,
  RootSortSummary,
} from '@/lib/filing/root-sort-types'
import {
  keptMoves,
  NO_CHANGES,
  type PlacementInput,
  type PlacementState,
} from '../../lib/placement-tree'
import { useElapsedSeconds, useTransferRate } from '../../hooks/use-transfer-rate'
import { isSortConflict, isWorking, phaseOf } from '../../lib/root-sort-phase'
import { RootSortReview } from './root-sort-review'
import { RootSortOutcome, RootSortProgress, RootSortStages } from './root-sort-status'

const POLL_MS = 2000
const NAMED_FAILURES = 5
const RATE_WINDOW_MS = 120_000
const WAITING_READS = 2

export interface RootSortDialogProps {
  shelf: RootSortShelf
  open: boolean
  onOpenChange: (open: boolean) => void
  onApplied?: () => void
}

type ActionError = 'conflict' | 'generic'

function changedListing(status: RootSortRunStatus): boolean {
  return status === 'applied' || status === 'undone'
}

export function RootSortDialog({
  shelf,
  open,
  onOpenChange,
  onApplied,
}: RootSortDialogProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const [summary, setSummary] = useState<RootSortSummary | null>(null)
  const [run, setRun] = useState<RootSortRunView | null>(null)
  const [reviewed, setReviewed] = useState<RootSortRunView['review']>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<ActionError | null>(null)
  const [choices, setChoices] = useState<PlacementState>(NO_CHANGES)
  const [onlyUnsure, setOnlyUnsure] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [waitingReads, setWaitingReads] = useState(0)
  const session = useRef(0)
  const onAppliedRef = useRef(onApplied)
  onAppliedRef.current = onApplied

  const current = run ?? summary?.run ?? null
  const phase = phaseOf(summary, run, loadFailed)
  const followedId = current?.id ?? null
  const followedStatus = current?.status ?? null
  const workingStatus = current !== null && isWorking(current.status) ? current.status : null
  const counting = workingStatus !== null && workingStatus !== 'grouping'
  const progressDone = current?.progress.done ?? 0
  const progressTotal = current?.progress.total ?? 0
  const rate = useTransferRate(progressDone, Math.max(0, progressTotal - progressDone), open && counting, RATE_WINDOW_MS)
  const groupingSince = workingStatus === 'grouping' && current ? Date.parse(current.updatedAt) : null
  const groupingElapsed = useElapsedSeconds(groupingSince, open && workingStatus === 'grouping')

  useEffect(() => {
    if (!open) return
    const id = ++session.current
    setSummary(null)
    setRun(null)
    setReviewed(null)
    setLoadFailed(false)
    setBusy(false)
    setActionError(null)
    setChoices(NO_CHANGES)
    setOnlyUnsure(false)
    fetchRootSortSummary(shelf).then(
      (next) => {
        if (id !== session.current) return
        setSummary(next)
        if (next.run?.review) setReviewed(next.run.review)
        if (next.run && changedListing(next.run.status)) onAppliedRef.current?.()
      },
      () => {
        if (id === session.current) setLoadFailed(true)
      }
    )
    return () => {
      session.current += 1
    }
  }, [open, shelf, attempt])

  useEffect(() => {
    if (!open || followedId === null || followedStatus === null || !isWorking(followedStatus)) return
    const id = session.current
    let inFlight = false
    const timer = window.setInterval(() => {
      if (inFlight) return
      inFlight = true
      fetchRootSortRun(followedId)
        .then(
          (next) => {
            if (id !== session.current) return
            setRun(next)
            setWaitingReads((reads) => (next.waiting ? reads + 1 : 0))
            setActionError(null)
            if (next.review) setReviewed(next.review)
            if (changedListing(next.status)) onAppliedRef.current?.()
          },
          () => {
            if (id === session.current) setActionError('generic')
          }
        )
        .finally(() => {
          inFlight = false
        })
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [open, followedId, followedStatus])

  const review = current?.review ?? null
  const input = useMemo<PlacementInput | null>(
    () =>
      review
        ? {
            folders: review.folders,
            documents: review.documents.map((document) => ({ ...document, name: nameWithoutMarkdownEnding(document.name) })),
            placements: review.placements,
            newFolders: review.newFolders,
          }
        : null,
    [review]
  )
  const kept = useMemo(() => (input ? keptMoves(input, choices) : null), [input, choices])
  const moveCount = kept?.moves.length ?? 0
  const names = useMemo(
    () => new Map((reviewed?.documents ?? []).map((document) => [document.id, nameWithoutMarkdownEnding(document.name)])),
    [reviewed]
  )
  const failedNames = (current?.moveFailures ?? []).flatMap((failure) => {
    const name = names.get(failure.documentId)
    return name ? [name] : []
  })

  const perform = (action: () => Promise<RootSortRunView>): void => {
    const id = session.current
    setBusy(true)
    setActionError(null)
    action()
      .then(
        (next) => {
          if (id !== session.current) return
          setRun(next)
          if (next.review) setReviewed(next.review)
        },
        (error: unknown) => {
          if (id === session.current) setActionError(isSortConflict(error) ? 'conflict' : 'generic')
        }
      )
      .finally(() => {
        if (id === session.current) setBusy(false)
      })
  }

  const close = (): void => onOpenChange(false)
  const canStart = summary !== null && summary.files > 0 && summary.folders > 0
  const canCancel = current !== null && (current.status === 'judging' || current.status === 'grouping' || current.status === 'ready')
  const cancel = (): void => {
    if (current) perform(() => cancelRootSortRun(current.id))
  }
  const start = (): void => perform(() => startRootSort(shelf))

  const judgedNothing = review !== null && review.documents.length > 0 && review.failedDocumentIds.length >= review.documents.length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[min(92dvh,56rem)] flex-col gap-4 sm:max-w-4xl"
        closeLabel={t('rootSort.close')}
      >
        <DialogHeader>
          <DialogTitle className="pr-10 text-base leading-snug">{t('rootSort.title')}</DialogTitle>
          <DialogDescription>{t('rootSort.description')}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <Arrival>
            {actionError !== null && (
              <Alert variant="destructive" className="mb-3">
                {actionError === 'conflict' ? t('rootSort.errors.conflict') : t('rootSort.errors.generic')}
              </Alert>
            )}
          </Arrival>

          {phase === 'loading' && (
            <p className="arrives text-muted-foreground text-sm">{t('rootSort.intro.reading')}</p>
          )}

          <Arrival>
            {phase === 'failed' && current === null && (
              <Alert variant="destructive">{t('rootSort.intro.loadFailed')}</Alert>
            )}
          </Arrival>

          {(phase === 'intro' || phase === 'working' || phase === 'review' || phase === 'done') && (
            <RootSortStages status={phase === 'intro' ? null : (current?.status ?? null)} />
          )}

          {phase === 'intro' && summary && (
            <div className="arrives mt-4 flex flex-col gap-3 text-sm">
              <p className="font-medium">
                {t('rootSort.intro.files', { count: summary.files })} ·{' '}
                {t('rootSort.intro.folders', { count: summary.folders })}
              </p>
              {summary.unreadable > 0 && (
                <p className="text-muted-foreground">
                  {t('rootSort.intro.unreadable', { count: summary.unreadable })}
                </p>
              )}
              {summary.truncated && (
                <p className="text-muted-foreground">{t('rootSort.intro.truncated')}</p>
              )}
              {summary.files === 0 && (
                <p className="text-muted-foreground">{t('rootSort.intro.nothing')}</p>
              )}
              {summary.files > 0 && summary.folders === 0 && (
                <p className="text-muted-foreground">{t('rootSort.intro.noFolders')}</p>
              )}
              {summary.files > 0 && summary.folders > 0 && (
                <p className="text-muted-foreground">{t('rootSort.intro.steps')}</p>
              )}
            </div>
          )}

          {current !== null && isWorking(current.status) && (
            <div className="arrives mt-4">
              <RootSortProgress
                status={current.status}
                done={current.progress.done}
                total={current.progress.total}
                waiting={current.waiting && waitingReads >= WAITING_READS}
                recent={current.recent}
                remainingSeconds={rate.etaSeconds}
                elapsedSeconds={groupingElapsed}
              />
            </div>
          )}

          {phase === 'review' && input && (
            <div className="arrives mt-4 flex flex-col gap-3">
              <Arrival>
                {current?.groupingError && (
                  <Alert>{t('rootSort.review.groupingFailed')}</Alert>
                )}
              </Arrival>
              {review && review.failedDocumentIds.length > 0 && !judgedNothing && (
                <p className="text-muted-foreground text-sm">
                  {t('rootSort.review.failed', { count: review.failedDocumentIds.length })}
                </p>
              )}
              <RootSortReview
                input={input}
                state={choices}
                onStateChange={setChoices}
                onlyUnsure={onlyUnsure}
                onOnlyUnsureChange={setOnlyUnsure}
                judgedNothing={judgedNothing}
              />
            </div>
          )}

          {phase === 'done' && current && (
            <div className="arrives mt-4">
              <RootSortOutcome
                moved={current.moved}
                failedCount={current.moveFailures.length}
                failedNames={failedNames.slice(0, NAMED_FAILURES)}
              />
            </div>
          )}

          {phase === 'undone' && (
            <div className="arrives flex flex-col gap-2 text-sm">
              <p className="font-medium">{t('rootSort.done.undone')}</p>
              {current && current.undoFailures.length > 0 && (
                <p className="text-destructive">{t('rootSort.done.undoFailed', { count: current.undoFailures.length })}</p>
              )}
            </div>
          )}

          {phase === 'cancelled' && <p className="arrives text-sm">{t('rootSort.cancelled')}</p>}

          {phase === 'failed' && current && (
            <div className="arrives flex flex-col gap-2 text-sm">
              <p className="font-medium">{t('rootSort.failed')}</p>
              {current.error && (
                <p className="text-muted-foreground break-words">
                  {current.error === 'stalled'
                    ? t('rootSort.failedReason.stalled')
                    : current.error === 'not_queued'
                      ? t('rootSort.failedReason.notQueued')
                      : current.error === 'requester_left'
                        ? t('rootSort.failedReason.requesterLeft')
                        : t('rootSort.failedReason.generic')}
                </p>
              )}
              {current.moved > 0 && <p>{t('rootSort.failedReason.partlyMoved', { count: current.moved })}</p>}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          {phase === 'intro' && (
            <>
              <Button type="button" variant="secondary" onClick={close}>
                {t('rootSort.close')}
              </Button>
              <Button type="button" disabled={busy || !canStart} onClick={start}>
                {t('rootSort.start')}
              </Button>
            </>
          )}
          {phase === 'working' && (
            <>
              {canCancel && (
                <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
                  {t('rootSort.cancel')}
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={close}>
                {t('rootSort.close')}
              </Button>
            </>
          )}
          {phase === 'review' && (
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
                {t('rootSort.cancel')}
              </Button>
              <Button type="button" variant="secondary" onClick={close}>
                {t('rootSort.close')}
              </Button>
              <Button
                type="button"
                disabled={busy || moveCount === 0 || !kept}
                onClick={() => {
                  if (current && kept) perform(() => applyRootSortRun(current.id, kept.moves))
                }}
              >
                {moveCount === 0 ? t('rootSort.apply.nothing') : t('rootSort.apply.move', { count: moveCount })}
              </Button>
            </>
          )}
          {phase === 'done' && (
            <>
              {current && current.moved > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => perform(() => undoRootSortRun(current.id))}
                >
                  {t('rootSort.done.undo')}
                </Button>
              )}
              <Button type="button" onClick={close}>
                {t('rootSort.close')}
              </Button>
            </>
          )}
          {(phase === 'undone' || phase === 'cancelled') && (
            <>
              <Button type="button" variant="secondary" onClick={close}>
                {t('rootSort.close')}
              </Button>
              <Button type="button" disabled={busy || !canStart} onClick={start}>
                {t('rootSort.start')}
              </Button>
            </>
          )}
          {phase === 'failed' && current && (
            <>
              <Button type="button" variant="secondary" onClick={close}>
                {t('rootSort.close')}
              </Button>
              {current.moved > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => perform(() => undoRootSortRun(current.id))}
                >
                  {t('rootSort.done.undo')}
                </Button>
              )}
              <Button type="button" disabled={busy} onClick={start}>
                {t('rootSort.restart')}
              </Button>
            </>
          )}
          {phase === 'failed' && current === null && (
            <>
              <Button type="button" variant="secondary" onClick={close}>
                {t('rootSort.close')}
              </Button>
              <Button type="button" onClick={() => setAttempt((count) => count + 1)}>
                {t('rootSort.retry')}
              </Button>
            </>
          )}
          {phase === 'loading' && (
            <Button type="button" variant="secondary" onClick={close}>
              {t('rootSort.close')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
