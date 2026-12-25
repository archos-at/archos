import { create } from 'zustand'
import type { PlanRevision } from '@/shared/cards/answer-places'

export interface AnswerPointer {
  messageId: string
  letter: string
  from: 'text' | 'plan'
  documentId: string | null
  key: number
}

export interface HoveredPlace {
  messageId: string
  letter: string
}

interface AnswerOnPlanState {
  picked: string | null
  pointed: AnswerPointer | null
  /** The place the pointer or the focus rests on, in the text or on the plan. */
  hovered: HoveredPlace | null
  /** The place let go of last whose view goes back to where the reader came from. */
  left: AnswerPointer | null
  shownOn: Readonly<Record<string, PlanRevision | null>>
}

export const useAnswerOnPlan = create<AnswerOnPlanState>(() => ({ picked: null, pointed: null, hovered: null, left: null, shownOn: {} }))

let issued = 0

export function pointAnswerPlace(
  messageId: string,
  letter: string,
  from: AnswerPointer['from'],
  documentId: string | null = null
): number {
  issued += 1
  useAnswerOnPlan.setState({
    pointed: { messageId, letter, from, documentId, key: issued },
    ...(from === 'text' ? { picked: messageId } : {}),
  })
  return issued
}

export const forgetAnswerPick = (): void => useAnswerOnPlan.setState({ picked: null, pointed: null, hovered: null })

/** Closes at once, also under a pointer that still rests on it: it opens again when the pointer comes back. */
export const letGoOfAnswerPlace = (): void => useAnswerOnPlan.setState({ pointed: null, hovered: null })

/** Lets go, and takes the view back to where the letter was pressed from. */
export const returnFromAnswerPlace = (): void =>
  useAnswerOnPlan.setState(({ pointed }) => ({ pointed: null, hovered: null, left: pointed }))

export const hoverAnswerPlace = (messageId: string, letter: string): void =>
  useAnswerOnPlan.setState({ hovered: { messageId, letter } })

/** Clears the hover only while it still rests on that place, so leaving one dot never clears the next. */
export const leaveAnswerPlace = (messageId: string, letter: string): void =>
  useAnswerOnPlan.setState((state) =>
    state.hovered?.messageId === messageId && state.hovered.letter === letter ? { hovered: null } : state
  )

export function showAnswersOn(documentId: string, revision: PlanRevision | null): () => void {
  useAnswerOnPlan.setState((state) => ({ shownOn: { ...state.shownOn, [documentId]: revision } }))
  return () =>
    useAnswerOnPlan.setState((state) => {
      if (state.shownOn[documentId] !== revision) return state
      const shownOn = { ...state.shownOn }
      delete shownOn[documentId]
      return { shownOn }
    })
}

export function answersShownOn(documentId: string): PlanRevision | null | undefined {
  const { shownOn } = useAnswerOnPlan.getState()
  return Object.hasOwn(shownOn, documentId) ? shownOn[documentId] : undefined
}
