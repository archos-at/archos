import type { AnswerCard } from '@/shared/cards/schemas'
import { isDrawnDesign } from './design-proposal'

interface AnswerWithCards {
  readonly id: string
  readonly cards?: readonly (AnswerCard | undefined)[]
}

/** Whether this answer holds the conversation's newest file and no look was drafted after it. */
export function holdsNewestFile(messages: readonly AnswerWithCards[], messageId: string, path: string): boolean {
  const marks = messages.flatMap((message) =>
    (message.cards ?? []).flatMap((card) => {
      if (card?.type === 'document_draft') return [`${message.id} ${card.path}`]
      if (card?.type === 'operation_proposal' && isDrawnDesign(card.operation, card.input ?? {})) return ['look']
      return []
    })
  )
  return marks.at(-1) === `${messageId} ${path}`
}
