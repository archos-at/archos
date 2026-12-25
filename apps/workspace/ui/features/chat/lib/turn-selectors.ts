import type { ChatMessage, Conversation, PendingInteraction } from '../types'
import type { ClientMessage } from '@/adapters/api/wire-v2'
import type { TurnView } from '@/lib/turns/turn-fold'
import { endsOnApproval, isQuestion, turnRowIndex, turnStartedBy } from './turn-row'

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

export const SAID_MESSAGE_TYPES: ReadonlySet<string> = new Set(['user', 'assistant', 'agent_response', 'error', 'prompt'])

const lastSaidIn = (messages: readonly ChatMessage[] | undefined): ChatMessage | undefined =>
  messages?.findLast((message) => SAID_MESSAGE_TYPES.has(message.messageType ?? ''))

export const openQuestionIn = (messages: readonly ChatMessage[] | undefined): PendingInteraction | null => {
  const last = lastSaidIn(messages)
  if (last?.messageType !== 'prompt' || last.isPromptResponded || !last.promptId) return null
  return { turnId: last.promptParentId ?? last.id, interactionId: last.promptId, input: last.promptInputType ?? 'text' }
}

export const questionIdOfTurn = (
  conversation: { id: string; messages: readonly ChatMessage[] } | null | undefined,
  turnId: string
): string => {
  const row = conversation?.messages[turnRowIndex(conversation.messages, { conversationId: conversation.id, turnId })]
  return row && isQuestion(row) ? row.id : turnId
}

export type InteractionResponse = Extract<ClientMessage, { interaction_id: string }>

export const answerTo = (question: PendingInteraction, conversationId: string, response: string): InteractionResponse => ({
  type: 'interaction_response',
  conversation_id: conversationId,
  turn_id: question.turnId,
  interaction_id: question.interactionId,
  answer: question.input === 'choice' ? { option_id: response } : { text: response },
})

export const waitsForYesOf = (messages: readonly ChatMessage[] | undefined, viewerId: string | null): boolean => {
  const last = lastSaidIn(messages)
  return last !== undefined && endsOnApproval(last) && !last.isPromptResponded && (!last.promptFor || last.promptFor === viewerId)
}

export { replyTurnId } from '@/lib/turns/reply-turn'

export interface OpenApproval {
  messageId: string
  interactionId: string
  proposalId: string
  summary: string
  /** Whose yes it waits for; null where the chat does not say. */
  askedOf: string | null
  /** The words of a decision that no work followed. */
  stalledOn: string | null
}

interface ChatState {
  currentConversation: Pick<Conversation, 'id' | 'messages'> | null
  turns: Record<string, TurnView>
  resumableTurn: { turnId: string } | null
  isRecoveryPending: boolean
}

/** The approval the chat ends on, until its decision has set the work going again. */
export const openApprovalIn = ({ currentConversation, turns, resumableTurn, isRecoveryPending }: ChatState): OpenApproval | null => {
  const last = lastSaidIn(currentConversation?.messages)
  if (!currentConversation || !last || !endsOnApproval(last) || runningTurnIn(turns, currentConversation.id)) return null
  const goesOnAs = turnStartedBy(currentConversation.id, last)!
  const goesOn = isRecoveryPending || resumableTurn?.turnId === goesOnAs || turns[goesOnAs] !== undefined
  if (last.isPromptResponded && goesOn) return null
  return {
    messageId: last.id,
    interactionId: last.promptId,
    proposalId: last.promptProposalId,
    summary: last.content,
    askedOf: last.promptFor ?? currentConversation.messages.findLast((message) => message.role === 'user')?.authorUserId ?? null,
    stalledOn: last.isPromptResponded ? (last.promptResponse ?? '') : null,
  }
}
