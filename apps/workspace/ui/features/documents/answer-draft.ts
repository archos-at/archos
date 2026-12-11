import { create } from 'zustand'
import type { AnswerDraftSource } from '@/lib/annotations/answer-annotation-client'
import type { AnswerAnnotationDraftView, AnswerPlace } from '@/lib/annotations/answer-annotation-wire'
import { openDocumentPeek } from './lib/open-filed-document'
import { isDocumentShown } from './lib/open-subject-file'

export interface HeldAnswerDraft {
  documentId: string
  body: string
  place: AnswerPlace | null
  answer: AnswerDraftSource
  key: number
}

interface AnswerDraftState {
  held: HeldAnswerDraft | null
  setOnPlan: Readonly<Record<string, number>>
}

export const useHeldAnswerDraft = create<AnswerDraftState>(() => ({ held: null, setOnPlan: {} }))

export const dropHeldAnswerDraft = (): void => useHeldAnswerDraft.setState({ held: null })

export const answerSetKey = (messageId: string, documentId: string): string => `${messageId}:${documentId}`

export function noteAnswerSet(messageId: string, documentId: string, number: number): void {
  useHeldAnswerDraft.setState((state) => ({ setOnPlan: { ...state.setOnPlan, [answerSetKey(messageId, documentId)]: number } }))
}

let issued = 0

export async function draftAnswerAsAnnotation(
  { conversationId, messageId, projectId }: { conversationId: string; messageId: string; projectId: string | null },
  { documentId, versionId, body, place }: AnswerAnnotationDraftView,
  open: typeof openDocumentPeek = openDocumentPeek
): Promise<boolean> {
  issued += 1
  const held = { documentId, body, place, answer: { conversationId, messageId, versionId }, key: issued }
  useHeldAnswerDraft.setState({ held })
  if (isDocumentShown(documentId)) return true
  const opened = await open({ documentId, projectId, source: projectId ? 'project' : 'session' })
  if (!opened && useHeldAnswerDraft.getState().held?.key === held.key) dropHeldAnswerDraft()
  return opened
}
