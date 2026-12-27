import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useChatStore } from '@/features/chat/store'
import {
  answerSetKey,
  draftAnswerAsAnnotation,
  noteAnswerSet,
  openAnswerAnnotation,
  useHeldAnswerDraft,
} from '@/features/documents/answer-draft'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { readAnswerAnnotationDraft } from '@/lib/annotations/answer-annotation-client'
import type { AnswerAnnotationDraftView } from '@/lib/annotations/answer-annotation-wire'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { MAX_PASSAGE_CHARS } from '@/lib/annotations/passage-wire'
import { useAskedArea, wordsAnswered, type AskedWords } from '../asked-area'

export interface AnswerAsAnnotation {
  offered: boolean
  setAs: number | null
  busy: boolean
  open: () => Promise<void>
}

type Source = { conversationId: string; messageId: string }

export const ANSWER_READ_WAITS_MS = [400, 800, 1600] as const

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function readFreshAnswerDraft(
  source: Source,
  documentId: string,
  read: typeof readAnswerAnnotationDraft = readAnswerAnnotationDraft,
  pause: (ms: number) => Promise<void> = wait
): Promise<AnswerAnnotationDraftView> {
  for (const ms of ANSWER_READ_WAITS_MS) {
    try {
      return await read(source, documentId)
    } catch (error) {
      if (!(error instanceof AnnotationRequestError) || error.status !== 404) throw error
      await pause(ms)
    }
  }
  return read(source, documentId)
}

export function useWordsAnswered(messageId: string | undefined): AskedWords | null {
  const words = useAskedArea((state) => state.words)
  return useChatStore((state) => (messageId ? wordsAnswered(state.currentConversation?.messages ?? [], messageId, words) : null))
}

export function useAnswerAsAnnotation({
  conversationId,
  messageId,
  documentId: documentShown,
  projectId,
  words = null,
}: {
  conversationId: string | null | undefined
  messageId: string | undefined
  documentId: string | null
  projectId: string | null
  words?: AskedWords | null
}): AnswerAsAnnotation {
  const t = useTranslations(chatCopy)
  const documentId = documentShown ?? words?.documentId ?? null
  const askedText = words && words.documentId === documentId ? words.text.slice(0, MAX_PASSAGE_CHARS) : null
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const set = useHeldAnswerDraft((state) => (messageId && documentId ? (state.setOnPlan[answerSetKey(messageId, documentId)] ?? null) : null))
  const open = useCallback(async (): Promise<void> => {
    if (!conversationId || !messageId || !documentId || busy) return
    const stillWanted = () => alive.current && useChatStore.getState().currentConversation?.id === conversationId
    const askedAbout = askedText ? { exact: askedText, prefix: '', suffix: '' } : null
    const opening = { conversationId, messageId, projectId, askedAbout, stillWanted }
    setBusy(true)
    try {
      if (set) {
        if (!(await openAnswerAnnotation(opening, documentId, set))) toast.error(t('answerActions.asAnnotationNotOpened'))
        return
      }
      const draft = await readFreshAnswerDraft({ conversationId, messageId }, documentId)
      if (!stillWanted()) return
      if (draft.alreadySet) {
        noteAnswerSet(messageId, documentId, draft.alreadySet)
        if (!(await openAnswerAnnotation(opening, documentId, draft.alreadySet))) toast.error(t('answerActions.asAnnotationNotOpened'))
        return
      }
      if (!draft.canSet) {
        toast.error(t('answerActions.asAnnotationNotAllowed'))
        return
      }
      const opened = await draftAnswerAsAnnotation(opening, draft)
      if (!stillWanted()) return
      if (!opened) toast.error(t('answerActions.asAnnotationNotOpened'))
      else if (!draft.place && !askedAbout) toast(t('answerActions.asAnnotationPickPlace'))
    } catch (error) {
      console.debug('[chat] could not read the answer as an annotation', error)
      if (stillWanted()) toast.error(t('answerActions.asAnnotationNotRead'))
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [conversationId, messageId, documentId, busy, set, projectId, askedText, t])
  return { offered: Boolean(conversationId && messageId && documentId), setAs: set?.number ?? null, busy, open }
}
