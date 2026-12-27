import { create } from 'zustand'
import type { AnswerDraftSource } from '@/lib/annotations/answer-annotation-client'
import type { AnswerAnnotationDraftView, AnswerPlace } from '@/lib/annotations/answer-annotation-wire'
import { placeOnPassage, type Passage } from '@/lib/annotations/passage-wire'
import { openDocumentPeek } from './lib/open-filed-document'
import { isDocumentShown, presentationForAnswerPlace } from './lib/open-subject-file'

export interface HeldAnswerDraft {
  documentId: string
  body: string
  place: (AnswerPlace & { passage?: Passage }) | null
  answer: AnswerDraftSource
  key: number
}

export interface AnswerSetAs {
  id: string
  number: number
}

export interface BroughtAnswerMark {
  documentId: string
  messageId: string
  set: AnswerSetAs
  key: number
}

interface AnswerDraftState {
  held: HeldAnswerDraft | null
  bringing: BroughtAnswerMark | null
  setOnPlan: Readonly<Record<string, AnswerSetAs>>
}

export const useHeldAnswerDraft = create<AnswerDraftState>(() => ({ held: null, bringing: null, setOnPlan: {} }))

export const dropHeldAnswerDraft = (): void => useHeldAnswerDraft.setState({ held: null })

export const letGoOfAnswerFor = (documentId: string): void =>
  useHeldAnswerDraft.setState((state) => ({
    held: state.held?.documentId === documentId ? null : state.held,
    bringing: state.bringing?.documentId === documentId ? null : state.bringing,
  }))

export const answerSetKey = (messageId: string, documentId: string): string => `${messageId}:${documentId}`

export function noteAnswerSet(messageId: string, documentId: string, set: AnswerSetAs): void {
  useHeldAnswerDraft.setState((state) => ({ setOnPlan: { ...state.setOnPlan, [answerSetKey(messageId, documentId)]: set } }))
}

export function forgetAnswerSet(messageId: string, documentId: string): void {
  useHeldAnswerDraft.setState((state) => {
    const { [answerSetKey(messageId, documentId)]: _gone, ...rest } = state.setOnPlan
    return { setOnPlan: rest }
  })
}

let issued = 0

type Opening = { conversationId: string; messageId: string; projectId: string | null; askedAbout?: Passage | null; stillWanted?: () => boolean }

const givenUp = (opening: Opening): boolean => opening.stillWanted !== undefined && !opening.stillWanted()

async function openFor(documentId: string, opening: Opening, open: typeof openDocumentPeek): Promise<{ opened: boolean; keep: boolean }> {
  const { projectId, stillWanted } = opening
  const opened = isDocumentShown(documentId) || (await open({ documentId, projectId, source: projectId ? 'project' : 'session', stillWanted, presentation: presentationForAnswerPlace() }))
  return { opened, keep: opened && !givenUp(opening) }
}

export async function draftAnswerAsAnnotation(
  opening: Opening,
  { documentId, versionId, body, place }: AnswerAnnotationDraftView,
  open: typeof openDocumentPeek = openDocumentPeek
): Promise<boolean> {
  if (givenUp(opening)) return true
  issued += 1
  const spot = opening.askedAbout ? placeOnPassage(opening.askedAbout) : place
  const held = { documentId, body, place: spot, answer: { conversationId: opening.conversationId, messageId: opening.messageId, versionId }, key: issued }
  useHeldAnswerDraft.setState({ held })
  const { opened, keep } = await openFor(documentId, opening, open)
  if (!keep && useHeldAnswerDraft.getState().held?.key === held.key) dropHeldAnswerDraft()
  return opened
}

export async function openAnswerAnnotation(
  opening: Opening,
  documentId: string,
  set: AnswerSetAs,
  open: typeof openDocumentPeek = openDocumentPeek
): Promise<boolean> {
  if (givenUp(opening)) return true
  issued += 1
  const bringing = { documentId, messageId: opening.messageId, set, key: issued }
  useHeldAnswerDraft.setState({ bringing, held: null })
  const { opened, keep } = await openFor(documentId, opening, open)
  if (!keep && useHeldAnswerDraft.getState().bringing?.key === bringing.key) useHeldAnswerDraft.setState({ bringing: null })
  return opened
}
