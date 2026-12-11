import { useMemo } from 'react'
import { toast } from 'sonner'
import type { AnswerPlaceLinks } from '@/shared/components/MarkdownRenderer/answer-block-context'
import type { AnswerCard } from '@/shared/cards/schemas'
import { answerLetterDocuments } from '@/shared/cards/answer-places'
import { openAnswerPlace } from '@/features/documents/open-answer-place'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useAnswerOnPlan } from '../answer-on-plan'

export function useAnswerPlaceLinks({
  messageId,
  cards,
  projectId,
  settled,
}: {
  messageId: string | undefined
  cards: readonly (AnswerCard | undefined)[] | undefined
  projectId: string | null
  settled: boolean
}): AnswerPlaceLinks | undefined {
  const t = useTranslations(chatCopy)
  const documents = useMemo(() => answerLetterDocuments(cards), [cards])
  const pointed = useAnswerOnPlan((state) =>
    state.pointed?.from === 'plan' && state.pointed.messageId === messageId ? state.pointed : null
  )
  return useMemo(() => {
    if (!settled) return undefined
    const open = (id: string) => (letter: string) => {
      const documentId = documents.get(letter)
      if (!documentId) return
      void openAnswerPlace({ messageId: id, documentId, letter, projectId }).then((opened) => {
        if (!opened) toast.error(t('answerActions.placeNotOpened'))
      })
    }
    return {
      lit: pointed ? { letter: pointed.letter, key: pointed.key } : null,
      has: (letter: string) => documents.has(letter),
      open: messageId ? open(messageId) : undefined,
    }
  }, [settled, messageId, documents, pointed, projectId, t])
}
