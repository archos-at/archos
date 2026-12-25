import { stillCalls, type ChatAttention } from '@/lib/conversations/chat-attention'
import type { ConversationActivity, UnseenEnd } from '@/lib/turns/conversation-activity'
import type { TurnView } from '@/lib/turns/turn-fold'
import type { ChatMessage, Conversation } from './types'
import { runningTurnIn, SAID_MESSAGE_TYPES } from './lib/turn-selectors'

interface KnownHere {
  turns: Record<string, TurnView>
  unseenAnswers: Record<string, UnseenEnd>
  currentUserId: string | null
  chatOnScreen: string | null
}

const waitsOn = (last: ChatMessage | undefined, viewerId: string | null): boolean =>
  last?.messageType === 'prompt' &&
  last.promptId !== undefined &&
  !last.isPromptResponded &&
  (!last.promptFor || last.promptFor === viewerId) &&
  stillCalls(new Date(last.timestamp))

const listingIsBehind = (said: readonly ChatMessage[], listed: ChatAttention): boolean => {
  const at = said.findIndex((message) => message.id === listed.messageId)
  return at >= 0 && at < said.length - 1
}

const endedElsewhere = (said: readonly ChatMessage[], turnId: string, listed: ChatAttention | null | undefined): boolean => {
  const question = said.find((message) => message.id === turnId)
  if (!listed || !question || said.some((message) => message.id === listed.messageId)) return false
  return +new Date(listed.saidAt) > +new Date(question.timestamp)
}

export const chatActivityOf = (
  { id, messages, attention, contentLocked }: Pick<Conversation, 'id' | 'messages' | 'attention' | 'contentLocked'>,
  { turns, unseenAnswers, currentUserId, chatOnScreen }: KnownHere
): ConversationActivity | null => {
  if (contentLocked) return null
  const said = messages.filter((message) => SAID_MESSAGE_TYPES.has(message.messageType ?? ''))
  const running = runningTurnIn(turns, id)
  if (running && !endedElsewhere(said, running.turnId, attention)) return running.interaction ? 'waiting' : 'working'

  const last = said.at(-1)
  const listed = attention && !listingIsBehind(said, attention) ? attention : null
  const answeredHere = last?.id === listed?.messageId && last?.isPromptResponded === true
  if (listed ? listed.waits && !answeredHere : waitsOn(last, currentUserId)) return 'waiting'
  if (id === chatOnScreen) return null
  return (listed?.unread === undefined ? unseenAnswers[id] : listed.unread) ?? null
}
