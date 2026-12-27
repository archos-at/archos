import { provisionalTitle } from '@/lib/conversations/provisional-title'
import type { Conversation } from '../types'

export function titledByFirstMessage(conversation: Conversation, text: string): Conversation {
  if (conversation.messages.some((message) => message.messageType === 'user')) return conversation
  return { ...conversation, title: provisionalTitle(text), titleProvisional: true }
}

export function named(conversation: Conversation, title: string): Conversation {
  const { titleProvisional: _settled, ...rest } = conversation
  return { ...rest, title }
}

export function settledTitle(conversation: Conversation): Conversation {
  return conversation.titleProvisional ? named(conversation, conversation.title) : conversation
}

export function keepsProvisionalTitle(local: Conversation | undefined, serverTitle: string | null | undefined): boolean {
  return local?.titleProvisional === true && (!serverTitle || serverTitle === local.title)
}

export function isRenamed(conversation: Conversation, firstQuestion: string): boolean {
  if (conversation.titleProvisional || !conversation.title) return false
  return conversation.title !== provisionalTitle(firstQuestion)
}
