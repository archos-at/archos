import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { answerSetKey, draftAnswerAsAnnotation, noteAnswerSet, useHeldAnswerDraft } from '@/features/documents/answer-draft'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { readAnswerAnnotationDraft } from '@/lib/annotations/answer-annotation-client'
import type { AnswerAnnotationDraftView } from '@/lib/annotations/answer-annotation-wire'
import { AnnotationRequestError } from '@/lib/annotations/client'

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

export function useAnswerAsAnnotation({
  conversationId,
  messageId,
  documentId,
  projectId,
}: {
  conversationId: string | null | undefined
  messageId: string | undefined
  documentId: string | null
  projectId: string | null
}): AnswerAsAnnotation {
  const t = useTranslations(chatCopy)
  const [busy, setBusy] = useState(false)
  const setAs = useHeldAnswerDraft((state) =>
    messageId && documentId ? (state.setOnPlan[answerSetKey(messageId, documentId)] ?? null) : null
  )
  const open = useCallback(async (): Promise<void> => {
    if (!conversationId || !messageId || !documentId || busy || setAs !== null) return
    setBusy(true)
    try {
      const draft = await readFreshAnswerDraft({ conversationId, messageId }, documentId)
      if (draft.alreadySet) {
        noteAnswerSet(messageId, documentId, draft.alreadySet.number)
        return
      }
      if (!draft.canSet) {
        toast.error(t('answerActions.asAnnotationNotAllowed'))
        return
      }
      const opened = await draftAnswerAsAnnotation({ conversationId, messageId, projectId }, draft)
      if (!opened) toast.error(t('answerActions.asAnnotationNotOpened'))
      else if (!draft.place) toast(t('answerActions.asAnnotationPickPlace'))
    } catch (error) {
      console.debug('[chat] could not read the answer as an annotation', error)
      toast.error(t('answerActions.asAnnotationNotRead'))
    } finally {
      setBusy(false)
    }
  }, [conversationId, messageId, documentId, busy, setAs, projectId, t])
  return { offered: Boolean(conversationId && messageId && documentId), setAs, busy, open }
}
