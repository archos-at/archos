import { create } from 'zustand'
import type { PlanRevision } from '@/shared/cards/answer-places'

export interface AnswerPointer {
  messageId: string
  letter: string
  from: 'text' | 'plan'
  documentId: string | null
  key: number
}

interface AnswerOnPlanState {
  picked: string | null
  pointed: AnswerPointer | null
  shownOn: Readonly<Record<string, PlanRevision | null>>
}

export const useAnswerOnPlan = create<AnswerOnPlanState>(() => ({ picked: null, pointed: null, shownOn: {} }))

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

export const forgetAnswerPick = (): void => useAnswerOnPlan.setState({ picked: null, pointed: null })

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
