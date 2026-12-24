'use client'

import { useState, type JSX } from 'react'
import { Check, Send, Undo2 } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isAgentKind } from '@/lib/agent-kind'
import { isLive, isMeasurement, type AnnotationView } from '@/lib/annotations/types'
import { isGuestId } from '@/lib/drawing-reviews/wire'
import { FixedIn } from '../guests/fixed-in'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { hasNoted, holderOf, isChange, raisedBy, raiserOf, type NextStep } from '../../../lib/review-balls'

export function BallActions({
  review,
  annotation,
  onAnnotate,
}: {
  review: DocumentReview
  annotation: AnnotationView
  /** "Annotate" on a change: start an item at the same spot. */
  onAnnotate?: (annotation: AnnotationView) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const me = review.me
  if (!me || isMeasurement(annotation)) return null
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    setFailed(false)
    try {
      await run()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const done = (how: 'changed' | 'no_change' | null) => act(() => review.update(annotation.id, { done: how ? { how } : null }))
  const raiser = raisedBy(annotation)
  const buttons: JSX.Element[] = []

  if (isChange(annotation)) {
    if (!hasNoted(annotation, me)) {
      buttons.push(
        <Button key="noted" type="button" size="sm" disabled={busy} onClick={() => void act(() => review.round.note([annotation.id]))} data-attr="thread-noted" data-testid="thread-noted">
          <Check className="size-3.5" aria-hidden />
          {t('review.ballActions.noted')}
        </Button>
      )
      if (onAnnotate && review.canAnnotate) {
        buttons.push(
          <Button key="annotate" type="button" variant="secondary" size="sm" onClick={() => onAnnotate(annotation)} data-attr="thread-change-annotate">
            {t('review.ballActions.annotate')}
          </Button>
        )
      }
    }
  } else if (isLive(annotation) && annotation.status === 'open') {
    const holder = holderOf(annotation)
    if (annotation.sentAt && raiserOf(annotation) === me) {
      const rest = agentLookedAfterDone(annotation)
      if (rest) {
        buttons.push(
          <Button key="split" type="button" size="sm" disabled={busy} onClick={() => void act(() => splitRest(review, annotation, t('review.ballActions.restOf', { number: annotation.number })))} data-attr="thread-split" data-testid="thread-split">
            {t('review.ballActions.split')}
          </Button>
        )
      }
      buttons.push(
        <Button key="confirm" type="button" variant={rest ? 'secondary' : 'default'} size="sm" disabled={busy} onClick={() => void act(() => review.update(annotation.id, { status: 'resolved', expectedStatus: 'open' }))} data-attr="thread-confirm" data-testid="thread-confirm">
          <Check className="size-3.5" aria-hidden />
          {t('review.ballActions.confirm')}
        </Button>,
        <Button key="back" type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void done(null)} data-attr="thread-send-back" data-testid="thread-send-back">
          {t('review.ballActions.sendBack')}
        </Button>
      )
    } else if (annotation.doneAt && annotation.doneBy === me && !annotation.sentAt) {
      const to = raiserOf(annotation)
      if (to && to !== me) {
        buttons.push(
          <Button key="send" type="button" size="sm" disabled={busy} onClick={() => void act(() => review.round.send(to))} data-attr="thread-send-done" data-testid="thread-send-done">
            <Send className="size-3.5" aria-hidden />
            {t('review.ballActions.sendTo', { name: raiser?.name ?? t('review.someone') })}
          </Button>
        )
      }
      buttons.push(
        <Button key="undo" type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void done(null)} data-attr="thread-undo-done" data-testid="thread-undo-done">
          <Undo2 className="size-3.5" aria-hidden />
          {t('review.ballActions.undoDone')}
        </Button>
      )
    } else if (holder === me && !annotation.doneAt && annotation.kind !== 'question' && raiserOf(annotation) !== me && isGuestId(me)) {
      buttons.push(
        <FixedIn key="fixed-in" busy={busy} onDone={(place) => void act(() => review.update(annotation.id, { done: { how: 'changed', in: place } }))} />
      )
    } else if (holder === me && !annotation.doneAt && annotation.kind !== 'question' && raiserOf(annotation) !== me) {
      buttons.push(
        <Button key="done" type="button" size="sm" disabled={busy} onClick={() => void done('changed')} data-attr="thread-mark-done" data-testid="thread-mark-done">
          <Check className="size-3.5" aria-hidden />
          {t('review.ballActions.markDone')}
        </Button>,
        <Button key="nochange" type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void done('no_change')} data-attr="thread-no-change" data-testid="thread-no-change">
          {t('review.ballActions.noChange')}
        </Button>
      )
    }
  }
  if (buttons.length === 0) return null
  return (
    <div className="space-y-2 border-t px-3 py-2.5" data-testid="thread-ball-actions">
      <div className="flex flex-wrap items-center gap-2">{buttons}</div>
      <Arrival>
        {failed && <FieldError>{t('review.actionFailed')}</FieldError>}
      </Arrival>
    </div>
  )
}

/** The steps that are not a decision: noting a change, marking it done, sending it back to who raised it. */
export async function runStep(review: DocumentReview, annotation: AnnotationView, step: Extract<NextStep, 'note' | 'send' | 'done'>): Promise<void> {
  const raiser = raiserOf(annotation)
  if (step === 'note') await review.round.note([annotation.id])
  else if (step === 'done') await review.update(annotation.id, { done: { how: 'changed' } })
  else if (raiser) await review.round.send(raiser)
}

function agentLookedAfterDone(annotation: AnnotationView): boolean {
  const doneAt = annotation.doneAt ? new Date(annotation.doneAt).getTime() : null
  return doneAt !== null && annotation.replies.some((reply) => isAgentKind(reply.authorKind) && new Date(reply.createdAt).getTime() > doneAt)
}

async function splitRest(review: DocumentReview, annotation: AnnotationView, title: string): Promise<void> {
  await review.create(
    {
      kind: annotation.kind === 'change' ? 'defect' : annotation.kind,
      body: title,
      assigneeUserId: annotation.assigneeUserId ?? annotation.doneBy ?? null,
      dueOn: annotation.dueOn,
    },
    { page: annotation.page, shape: annotation.shape, x: annotation.x, y: annotation.y, w: annotation.w, h: annotation.h, points: annotation.points ?? null }
  )
  await review.update(annotation.id, { status: 'resolved', expectedStatus: 'open' })
}
