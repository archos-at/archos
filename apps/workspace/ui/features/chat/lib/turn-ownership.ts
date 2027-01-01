import type { ChatMessage, ChatStore } from '../types'
import { SAID_MESSAGE_TYPES, questionIdOfTurn, runningTurnIn } from './turn-selectors'

export const ownsUnansweredTurnIn = (
  messages: ChatMessage[] | undefined,
  currentUserId: string | null
): boolean => {
  if (!messages?.length) return false
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    if (!SAID_MESSAGE_TYPES.has(message.messageType ?? '')) continue
    if (message.messageType === 'prompt') {
      if (!message.isPromptResponded) return true
      continue
    }
    if (message.messageType === 'user') {
      return !message.authorUserId || message.authorUserId === currentUserId
    }
    return message.isStreaming === true
  }
  return false
}

/** In a shared chat a colleague watches the answer too; only who asked may take something back from it. */
export const ownsRunningTurnIn = ({
  turns,
  currentConversation,
  currentUserId,
}: Pick<ChatStore, 'turns' | 'currentConversation' | 'currentUserId'>): boolean => {
  const running = runningTurnIn(turns, currentConversation?.id)
  const questionId = running && questionIdOfTurn(currentConversation, running.turnId)
  const author = currentConversation?.messages.find(({ id }) => id === questionId)?.authorUserId
  return !author || author === currentUserId
}
