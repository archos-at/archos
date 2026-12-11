import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'

export type AnswerAsAnnotationState = 'idle' | 'setting' | 'set'

const NO_PLACE = 422

export function useAnswerAsAnnotation({
  conversationId,
  messageId,
  documentId,
}: {
  conversationId: string | null | undefined
  messageId: string | undefined
  documentId: string | null
}): { offered: boolean; state: AnswerAsAnnotationState; set: () => Promise<void> } {
  const t = useTranslations(chatCopy)
  const [state, setState] = useState<AnswerAsAnnotationState>('idle')
  const set = useCallback(async (): Promise<void> => {
    if (!conversationId || !messageId || !documentId || state !== 'idle') return
    setState('setting')
    const path = `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/annotation`
    let status = 0
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId }),
      })
      status = response.status
    } catch (error) {
      console.debug('[chat] could not set the answer as an annotation', error)
    }
    if (status >= 200 && status < 300) {
      setState('set')
      toast.success(t('answerActions.asAnnotationSet'))
      return
    }
    setState('idle')
    toast.error(t(status === NO_PLACE ? 'answerActions.asAnnotationNoPlace' : 'answerActions.asAnnotationFailed'))
  }, [conversationId, messageId, documentId, state, t])
  return { offered: Boolean(conversationId && messageId && documentId), state, set }
}
