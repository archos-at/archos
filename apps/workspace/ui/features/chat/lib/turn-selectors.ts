import type { ChatMessage, PendingInteraction } from '../types'
import type { ClientMessage } from '@/adapters/api/wire-v2'
import { questionOfTurn } from '@/lib/turns/reply-turn'
import type { TurnView } from '@/lib/turns/turn-fold'

export const runningTurnIn = (
  turns: Record<string, TurnView>,
  conversationId: string | undefined
): TurnView | undefined =>
  conversationId
    ? Object.values(turns).find((view) => view.conversationId === conversationId && view.phase === 'running')
    : undefined

import type { UnseenEnd } from '@/lib/turns/conversation-activity'

export { conversationActivity, type ConversationActivity, type UnseenEnd } from '@/lib/turns/conversation-activity'

export const withUnseenAnswer = (
  state: { unseenAnswers: Record<string, UnseenEnd>; currentConversation: { id: string } | null },
  conversationId: string,
  end: UnseenEnd = 'answered'
): Record<string, UnseenEnd> => {
  const marked = state.unseenAnswers[conversationId]
  if (state.currentConversation?.id === conversationId || marked === end || marked === 'failed') return state.unseenAnswers
  return { ...state.unseenAnswers, [conversationId]: end }
}

export const withoutUnseenAnswer = (
  unseenAnswers: Record<string, UnseenEnd>,
  conversationId: string
): Record<string, UnseenEnd> => {
  if (!unseenAnswers[conversationId]) return unseenAnswers
  const { [conversationId]: _seen, ...rest } = unseenAnswers
  return rest
}

export const turnStateFor = (
  turns: Record<string, TurnView>,
  conversationId: string | undefined
): { isStreaming: boolean; isLoading: boolean; pendingInteraction: PendingInteraction | null } => {
  const view = runningTurnIn(turns, conversationId)
  const request = view?.interaction
  return {
    isStreaming: Boolean(view && !request),
    isLoading: view?.lastSeq === 0,
    pendingInteraction: view && request
      ? { turnId: view.turnId, interactionId: request.interaction_id, input: request.input }
      : null,
  }
}

const SAID: ReadonlySet<string> = new Set(['user', 'assistant', 'agent_response', 'error', 'prompt'])

export const openQuestionIn = (messages: readonly ChatMessage[] | undefined): PendingInteraction | null => {
  const last = messages?.findLast((message) => SAID.has(message.messageType ?? ''))
  if (last?.messageType !== 'prompt' || last.isPromptResponded || !last.promptId) return null
  return { turnId: last.promptParentId ?? last.id, interactionId: last.promptId, input: last.promptInputType ?? 'text' }
}

export const questionIdOfTurn = (
  conversation: { id: string; messages: readonly ChatMessage[] } | null | undefined,
  turnId: string
): string => (conversation && questionOfTurn(conversation.messages, conversation.id, turnId)?.id) || turnId

export type InteractionResponse = Extract<ClientMessage, { interaction_id: string }>

export const answerTo = (question: PendingInteraction, conversationId: string, response: string): InteractionResponse => ({
  type: 'interaction_response',
  conversation_id: conversationId,
  turn_id: question.turnId,
  interaction_id: question.interactionId,
  answer: question.input === 'choice' ? { option_id: response } : { text: response },
})
