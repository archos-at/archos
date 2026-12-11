import { create } from 'zustand'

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
}

export const useAnswerOnPlan = create<AnswerOnPlanState>(() => ({ picked: null, pointed: null }))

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
