import { questionBefore } from '../asked-area'
import { useChatStore } from '../store'

/** What was asked for this answer, as it stands in the open chat. */
export function questionOf(answerId: string): string | null {
  const messages = useChatStore.getState().currentConversation?.messages ?? []
  const questionId = questionBefore(messages, messages.findIndex((message) => message.id === answerId))
  return messages.find((message) => message.id === questionId)?.content ?? null
}
