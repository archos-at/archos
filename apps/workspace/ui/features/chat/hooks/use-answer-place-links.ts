import { useMemo } from 'react'
import type { AnswerPlaceLinks } from '@/shared/components/MarkdownRenderer/answer-block-context'
import type { AnswerCard } from '@/shared/cards/schemas'
import { answerDocumentOf } from '@/features/documents/lib/answer-places'
import { openAnswerPlace } from '@/features/documents/lib/open-answer-place'
import { useAnswerOnPlan } from '../lib/answer-on-plan'

export function useAnswerPlaceLinks({
  messageId,
  cards,
  projectId,
}: {
  messageId: string | undefined
  cards: readonly (AnswerCard | undefined)[] | undefined
  projectId: string | null
}): AnswerPlaceLinks | undefined {
  const documentId = useMemo(() => answerDocumentOf({ cards }), [cards])
  const pointed = useAnswerOnPlan((state) =>
    state.pointed?.from === 'plan' && state.pointed.messageId === messageId ? state.pointed : null
  )
  return useMemo(() => {
    if (!messageId || !documentId) return undefined
    return {
      lit: pointed ? { letter: pointed.letter, key: pointed.key } : null,
      open: (letter: string) => void openAnswerPlace({ messageId, documentId, letter, projectId }),
    }
  }, [messageId, documentId, pointed, projectId])
}
