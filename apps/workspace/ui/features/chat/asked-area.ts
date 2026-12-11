import { create } from 'zustand'
import type { AskFrame, FramedRegion } from './ask-frame'

export interface AskedArea {
  documentId: string
  region: FramedRegion
  questionId: string
}

interface AskedAreaState {
  area: AskedArea | null
}

export const useAskedArea = create<AskedAreaState>(() => ({ area: null }))

export function keepAskedArea(questionId: string, sent: AskFrame | null): void {
  useAskedArea.setState({ area: sent ? { documentId: sent.documentId, region: sent.region, questionId } : null })
}

export function dropAskedArea(documentId: string): boolean {
  const { area } = useAskedArea.getState()
  if (area?.documentId !== documentId) return false
  useAskedArea.setState({ area: null })
  return true
}

export function standsWithShownTurn(
  area: AskedArea,
  messages: readonly { id: string }[],
  pickedAnswer: string | null
): boolean {
  const question = messages.findIndex((message) => message.id === area.questionId)
  if (question < 0) return false
  return pickedAnswer === null || messages.findIndex((message) => message.id === pickedAnswer) > question
}
