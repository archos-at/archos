'use client'

import { useCallback, useEffect, type JSX } from 'react'
import { useReviewCalibration, type ReviewCalibration } from '../../hooks/use-review-calibration'
import type { DocumentReview } from '../../hooks/use-document-review'
import { pageWideRatio } from '../../lib/sheet-snap'
import { InlineMarkPeek } from '../inline-mark-peek'
import { CalibrationPageLayer } from '../review/calibration-page-layer'
import { ReviewCardSheet } from '../review/document-review/review-card-sheet'
import { useCopyLink } from '../review/document-review/copy-link'
import { MeasureStack } from '../review/measure/measure-stack'
import { ScaleControl } from '../review/measure/scale-control'
import { ReviewPageLayer } from '../review/review-page-layer'
import { DraftCard, ThreadCard, type CardPlacement } from '../review/thread-card'

export interface PlanLayerProps {
  review: DocumentReview
  documentName: string
  canPickAssignee: boolean
  linkBase: string | null
  cardsBeside: boolean
}

export function usePlanCalibration(review: DocumentReview): ReviewCalibration {
  const calibration = useReviewCalibration(review, { eager: review.tape.available })
  const { refresh } = review.tape
  useEffect(() => {
    refresh()
  }, [calibration.calibrations, refresh])
  return calibration
}

function usePlanCard({ review, canPickAssignee, linkBase, calibration }: PlanLayerProps & { calibration: ReviewCalibration }) {
  const { copyLink } = useCopyLink({ popoutHref: linkBase, documentId: review.documentId })
  const selected = review.annotations.find((annotation) => annotation.id === review.selectedId) ?? null
  return (placement: CardPlacement): JSX.Element | null => {
    if (review.draft) {
      return (
        <DraftCard
          review={review}
          draft={review.draft}
          placement={placement}
          canPickAssignee={canPickAssignee}
          onSetScale={calibration.beginSetting}
        />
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
      />
    )
  }
}

export function PlanPageLayer({
  page,
  calibration,
  ...props
}: PlanLayerProps & { page: number; calibration: ReviewCalibration }): JSX.Element {
  const { review, cardsBeside } = props
  const card = usePlanCard({ ...props, calibration })
  return (
    <>
      <CalibrationPageLayer page={page} calibration={calibration} />
      <ReviewPageLayer
        page={page}
        review={review}
        focused
        blocked={calibration.setting}
        renderThread={
          cardsBeside ? ({ placement }) => (review.draft && review.draft.page !== page ? null : card(placement)) : undefined
        }
      />
      <InlineMarkPeek page={page} review={review} />
    </>
  )
}

export function PlanCardSheet({ calibration, ...props }: PlanLayerProps & { calibration: ReviewCalibration }): JSX.Element | null {
  const { review, documentName, cardsBeside } = props
  const card = usePlanCard({ ...props, calibration })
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

export function PlanMeasure({
  review,
  page,
  touch,
  calibration,
}: {
  review: DocumentReview
  page: number
  touch: boolean
  calibration: ReviewCalibration
}): JSX.Element | null {
  return (
    <MeasureStack
      review={{ tool: review.tool, setTool: review.setTool, tape: review.tape }}
      page={page}
      touch={touch}
      scale={<ScaleControl calibration={calibration} page={page} estimatedRatio={pageWideRatio(review.tape.scaleOf(page))} />}
      onSetScale={calibration.beginSetting}
      settingScale={calibration.setting}
    />
  )
}
