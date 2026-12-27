import type { ChatMessage } from './types'

type RepeatableMessage = Pick<ChatMessage, 'id' | 'messageType' | 'content' | 'failed' | 'replacesMessageId'>

const isAnswer = (message: RepeatableMessage): boolean =>
  message.messageType === 'agent_response' && !message.failed && Boolean(message.content?.trim())

export function withoutReplacedQuestions<T extends RepeatableMessage>(messages: readonly T[]): T[] {
  const hidden = new Set<string>()
  messages.forEach((message, repeatedAt) => {
    if (!message.replacesMessageId) return
    const askedAt = messages.findIndex((earlier) => earlier.id === message.replacesMessageId)
    if (askedAt < 0 || askedAt >= repeatedAt) return
    const between = messages.slice(askedAt + 1, repeatedAt)
    if (between.some(isAnswer)) return
    hidden.add(message.replacesMessageId)
    for (const attempt of between) {
      if (attempt.messageType === 'error' || attempt.messageType === 'agent_response') hidden.add(attempt.id)
    }
  })
  return messages.filter((message) => !hidden.has(message.id))
}
