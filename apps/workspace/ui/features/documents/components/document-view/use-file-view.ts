'use client'

import { returnFromAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { ReviewCalibration } from '../../hooks/use-review-calibration'
import { back, fileViewOf, take, type FileTool, type PlanLayer } from '../../lib/file-view-machine'
import { draftInTheWay, useDraftWritten } from '../review/thread-card/draft-written'
import type { PlanFrame } from './plan-frame'
import type { PlanMarks } from './use-plan-marks'
import type { PlanRooms } from './use-plan-rooms'

/** Where a step back was asked for: on the plan, or in the empty chat field beside it, which leaves a written draft alone. */
export type StepFrom = 'plan' | 'chat'

type Sources = { review: DocumentReview; calibration: ReviewCalibration; frame: PlanFrame; rooms: PlanRooms; arm: PlanMarks['arm']; page: number; answer: AnswerOnPlan | null }

export function useFileView({ review, calibration, frame, rooms, arm, page, answer }: Sources) {
  const { annotations, draft, select, selectedId, setDraft, setTool, tape } = review
  const placeHeld = useAnswerOnPlan(({ pointed }) => pointed !== null && pointed.messageId === answer?.messageId)
  const selected = { frame: frame.offered !== null, annotation: annotations.some(({ id }) => id === selectedId), room: rooms.selected !== null, place: placeHeld }
  const state = fileViewOf({ tool: review.tool, tape, draft, scale: calibration, unscaled: tape.unscaled(tape.page ?? page), frameHeld: frame.held !== null, selected })
  const written = useDraftWritten(review.documentId)
  const steps: Record<PlanLayer, () => unknown> = {
    scale: calibration.back, draft: () => setDraft(null), placed: tape.clear, tool: () => setTool('select'),
    frame: frame.dropOffered, annotation: () => select(null), room: rooms.close, place: returnFromAnswerPlace,
  }
  return {
    state,
    hold: (tool: FileTool) => state.tool === tool || arm(tool),
    take: (tool: FileTool) => (tool === 'ask' && frame.offered ? frame.ask(frame.offered) : arm(take(state, tool))),
    stepBack: (from: StepFrom = 'plan') => {
      const step = back(state)
      if (!step || (from === 'chat' && step === 'draft' && draftInTheWay(draft, written, null))) return false
      steps[step]()
      return true
    },
  }
}
