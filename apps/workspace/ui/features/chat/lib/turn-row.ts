import { questionOfTurn, replyTurnId } from '@/lib/turns/reply-turn'
import type { ChatMessage } from '../types'

interface TurnOfChat {
  conversationId: string
  turnId: string
}

export const isQuestion = (message: ChatMessage): boolean => message.messageType === 'user' || message.role === 'user'

/** A question or an approval its turn ended on, whose reply starts the turn that goes on. */
export const endsOnPrompt = (message: ChatMessage): message is ChatMessage & { promptId: string } =>
  message.promptId !== undefined && message.promptParentId === undefined

export const endsOnApproval = (message: ChatMessage): message is ChatMessage & { promptId: string; promptProposalId: string } =>
  endsOnPrompt(message) && message.promptProposalId !== undefined

export const startsTurn = (message: ChatMessage): boolean => isQuestion(message) || endsOnPrompt(message)

export const turnStartedBy = (conversationId: string, message: ChatMessage): string | undefined => {
  if (isQuestion(message)) return message.id
  if (!endsOnPrompt(message)) return undefined
  return replyTurnId(conversationId, { turnId: message.id, interactionId: message.promptId })
}

/** The row that shows the turn's steps: its question, the approval its decision went on from, or the question a reply goes back to. */
export const turnRowIndex = (messages: readonly ChatMessage[], { conversationId, turnId }: TurnOfChat): number => {
  const asked = messages.findIndex((message) => message.id === turnId)
  if (asked >= 0) return asked
  const approval = messages.findLastIndex((message) => turnStartedBy(conversationId, message) === turnId)
  if (approval >= 0) return approval
  const question = questionOfTurn(messages, conversationId, turnId)
  return question ? messages.indexOf(question) : -1
}
