import type { ChatMessage } from '../types'
import { SAID_MESSAGE_TYPES } from './turn-selectors'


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
