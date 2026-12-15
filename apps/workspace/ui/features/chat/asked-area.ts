import { create } from 'zustand'
import { readsOn, type PlanRevision } from '@/shared/cards/answer-places'
import type { AskFrame, FramedRegion } from './ask-frame'

export interface AskedArea {
  documentId: string
  region: FramedRegion
  drawnOn: string | null
  questionId: string
  askedAt: Date
}

interface AskedAreaState {
  area: AskedArea | null
}

export const useAskedArea = create<AskedAreaState>(() => ({ area: null }))

export function keepAskedArea(questionId: string, sent: AskFrame | null, askedAt = new Date()): void {
  useAskedArea.setState({
    area:
      sent && 'region' in sent
        ? { documentId: sent.documentId, region: sent.region, drawnOn: sent.drawnOn, questionId, askedAt }
        : null,
  })
}

export function dropAskedArea(documentId?: string): boolean {
  const { area } = useAskedArea.getState()
  if (!area || (documentId !== undefined && area.documentId !== documentId)) return false
  useAskedArea.setState({ area: null })
  return true
}

interface Said {
  id: string
  role: string
}

export interface PlanTurn {
  messages: readonly Said[]
  answer: string | null
  picked: string | null
  revision: PlanRevision | null
}

const questionBefore = (messages: readonly Said[], end: number): string | null =>
  messages.slice(0, Math.max(end, 0)).findLast((message) => message.role === 'user')?.id ?? null

function standsWithAnswer(questionId: string, { messages, answer, picked }: PlanTurn): boolean {
  const newestQuestion = questionBefore(messages, messages.length)
  if (answer === null) return newestQuestion === questionId
  if (questionBefore(messages, messages.findIndex((message) => message.id === answer)) === questionId) return true
  const anotherQuestionsAnswerPicked = answer === picked
  return !anotherQuestionsAnswerPicked && newestQuestion === questionId
}

export function askedAreaShown(area: AskedArea, turn: PlanTurn): FramedRegion | null {
  if (!readsOn(area.drawnOn, area.askedAt, turn.revision)) return null
  return standsWithAnswer(area.questionId, turn) ? area.region : null
}
