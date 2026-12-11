import { create } from 'zustand'

export interface AnswerPointer {
  messageId: string
  letter: string
  from: 'text' | 'plan'
  key: number
}

interface AnswerOnPlanState {
  picked: string | null
  pointed: AnswerPointer | null
}

export const useAnswerOnPlan = create<AnswerOnPlanState>(() => ({ picked: null, pointed: null }))

let issued = 0

export function pointAnswerPlace(messageId: string, letter: string, from: AnswerPointer['from']): void {
  issued += 1
  useAnswerOnPlan.setState({
    pointed: { messageId, letter, from, key: issued },
    ...(from === 'text' ? { picked: messageId } : {}),
  })
}
