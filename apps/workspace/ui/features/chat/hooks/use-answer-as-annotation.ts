import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { answerSetKey, draftAnswerAsAnnotation, useHeldAnswerDraft } from '@/features/documents/answer-draft'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { readAnswerAnnotationDraft } from '@/lib/annotations/answer-annotation-client'
import type { AnswerAnnotationDraftView } from '@/lib/annotations/answer-annotation-wire'

export interface AnswerAsAnnotation {
  offered: boolean
  setAs: number | null
  busy: boolean
  open: () => Promise<void>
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
  const [draft, setDraft] = useState<AnswerAnnotationDraftView | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setDraft(null)
    if (!conversationId || !messageId || !documentId) return
    let current = true
    readAnswerAnnotationDraft({ conversationId, messageId }, documentId).then(
      (read) => current && setDraft(read),
      (error: unknown) => console.debug('[chat] could not read the answer as an annotation', error)
    )
    return () => {
      current = false
    }
  }, [conversationId, messageId, documentId])
  const setHere = useHeldAnswerDraft((state) =>
    messageId && documentId ? state.setOnPlan[answerSetKey(messageId, documentId)] : undefined
  )
  const setAs = setHere ?? draft?.alreadySet?.number ?? null
  const open = useCallback(async (): Promise<void> => {
    if (!conversationId || !messageId || !draft || busy || setAs !== null) return
    setBusy(true)
    const opened = await draftAnswerAsAnnotation({ conversationId, messageId, projectId }, draft)
    setBusy(false)
    if (!opened) toast.error(t('answerActions.asAnnotationNotOpened'))
    else if (!draft.place) toast(t('answerActions.asAnnotationPickPlace'))
  }, [conversationId, messageId, draft, busy, setAs, projectId, t])
  return { offered: draft?.canSet === true, setAs, busy, open }
}
