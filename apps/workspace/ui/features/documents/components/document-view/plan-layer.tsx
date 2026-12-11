'use client'

import { useCallback, useEffect, type JSX, type ReactNode } from 'react'
import { FloatingNote, FloatingToolbar } from '@/components/ui/floating-toolbar'
import type { AnnotationView } from '@/lib/annotations/types'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useReviewCalibration, type ReviewCalibration } from '../../hooks/use-review-calibration'
import type { DocumentReview } from '../../hooks/use-document-review'
import { pageWideRatio } from '../../lib/sheet-snap'
import { InlineMarkPeek } from '../inline-mark-peek'
import { CalibrationPageLayer } from '../review/calibration-page-layer'
import { ReviewCardSheet } from '../review/document-review/review-card-sheet'
import { useCopyLink } from '../review/document-review/copy-link'
import { ScaleControl } from '../review/measure/scale-control'
import { ReviewPageLayer } from '../review/review-page-layer'
import { DraftCard, ThreadCard, type CardPlacement } from '../review/thread-card'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import { AnswerPlacesLayer } from './plan-answer'
import { PlanFrameLayer, type PlanFrame } from './plan-frame'

export interface PlanLayerProps {
  review: DocumentReview
  documentName: string
  canPickAssignee: boolean
  linkBase: string | null
  cardsBeside: boolean
  meetingBlock?: (annotation: AnnotationView) => ReactNode
  frame: PlanFrame
  answer: AnswerOnPlan | null
  drawing: boolean
}

export function usePlanCalibration(review: DocumentReview): ReviewCalibration {
  const calibration = useReviewCalibration(review, { eager: review.tape.available })
  const { refresh } = review.tape
  useEffect(() => {
    refresh()
  }, [calibration.calibrations, refresh])
  return calibration
}

function usePlanCard({ review, canPickAssignee, linkBase, meetingBlock }: PlanLayerProps) {
  const { copyLink } = useCopyLink({ popoutHref: linkBase, documentId: review.documentId })
  const selected = review.annotations.find((annotation) => annotation.id === review.selectedId) ?? null
  return (placement: CardPlacement): JSX.Element | null => {
    if (review.draft) {
      return (
        <DraftCard key={review.draft.answer?.messageId ?? 'draft'} review={review} draft={review.draft} placement={placement} canPickAssignee={canPickAssignee} />
      )
    }
    if (!selected) return null
    return (
      <ThreadCard
        key={selected.id}
        review={review}
        annotation={selected}
        placement={placement}
        canPickAssignee={canPickAssignee}
        onCopyLink={copyLink}
        meetingBlock={meetingBlock?.(selected)}
      />
    )
  }
}

export function PlanPageLayer({
  page,
  calibration,
  ...props
}: PlanLayerProps & { page: number; calibration: ReviewCalibration }): JSX.Element {
  const { review, cardsBeside, frame } = props
  const card = usePlanCard(props)
  return (
    <>
      <CalibrationPageLayer page={page} calibration={calibration} />
      <PlanFrameLayer page={page} frame={frame} documentId={review.documentId} drawing={props.drawing} />
      <ReviewPageLayer
        page={page}
        review={review}
        focused
        onAsk={(region) => frame.ask(region, 'word')}
        onRegionDrawn={(region) => frame.drawnWithWord('annotated', region)}
        blocked={calibration.setting}
        renderThread={
          cardsBeside ? ({ placement }) => (review.draft && review.draft.page !== page ? null : card(placement)) : undefined
        }
      />
      <AnswerPlacesLayer page={page} answer={props.answer} />
      <InlineMarkPeek page={page} review={review} />
    </>
  )
}

export function PlanCardSheet(props: PlanLayerProps): JSX.Element | null {
  const { review, documentName, cardsBeside } = props
  const card = usePlanCard(props)
  const { draft, select, setDraft } = review
  const closeCard = useCallback(() => {
    if (draft) setDraft(null)
    else select(null)
  }, [draft, select, setDraft])
  if (cardsBeside) return null
  return (
    <ReviewCardSheet
      review={review}
      documentName={documentName}
      dockOpen={Boolean(review.draft || review.selectedId)}
      closeCard={closeCard}
      dockedAsk={null}
      threadCard={card}
    />
  )
}

function useTrouble(tape: DocumentReview['tape']): string | null {
  const t = useTranslations(filesCopy)
  if (tape.phase === 'failed') return t('review.measure.failed')
  if (tape.phase === 'refused') return t(`review.measure.refused.${tape.refusal?.code ?? 'other'}`)
  return null
}

export function PlanMeasure({
  review,
  page,
  calibration,
}: {
  review: DocumentReview
  page: number
  calibration: ReviewCalibration
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { tape } = review
  const shownPage = tape.page ?? page
  const { load } = tape
  useEffect(() => {
    load(shownPage)
  }, [load, shownPage])
  const trouble = useTrouble(tape)
  const valueShown = tape.reading !== null || tape.provisional !== null
  const doubt = tape.unscaled(shownPage) || (tape.doubtful && valueShown) || calibration.open
  if (!doubt && !trouble) return null
  return (
    <div className="flex flex-col items-center gap-1.5">
      {doubt && (
        <FloatingToolbar className="pointer-events-auto" data-testid="plan-scale-line">
          <ScaleControl
            calibration={calibration}
            page={shownPage}
            estimatedRatio={pageWideRatio(tape.scaleOf(shownPage))}
            label={t('review.measure.checkScale')}
          />
        </FloatingToolbar>
      )}
      {trouble && !calibration.setting && (
        <FloatingNote
          role="alert"
          data-testid="review-tool-hint"
          data-phase={tape.phase}
          data-code={tape.refusal?.code}
          title={tape.refusal ? [tape.refusal.reason, tape.refusal.remedy].filter(Boolean).join(' ') : undefined}
        >
          {trouble}
        </FloatingNote>
      )}
    </div>
  )
}
