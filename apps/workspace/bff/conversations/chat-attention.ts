import type { UnseenEnd } from '@/lib/turns/conversation-activity'

export const SAID_MESSAGE_TYPES = ['user', 'assistant', 'agent_response', 'error', 'prompt'] as const

const DAY_MS = 86_400_000
export const CALLS_FOR_DAYS = 14

/** A question or an answer nobody took up in two weeks has gone by: its chat stops calling. */
export const stillCalls = (saidAt: Date, now = Date.now()): boolean => now - +saidAt < CALLS_FOR_DAYS * DAY_MS

export interface ChatAttention {
  messageId: string
  saidAt: Date | string
  waits: boolean
  /** What lies there unread; absent where nobody kept how far the person has read. */
  unread?: UnseenEnd | null
}

export interface LastSaid {
  messageId: string
  saidAt: Date
  role: string
  messageType: string | null
  openPrompt: boolean
  promptFor: string | null
  read: { at: Date; messageId: string | null } | null
}

export function chatAttentionOf(last: LastSaid, viewerId: string, now = Date.now()): ChatAttention | null {
  if (!stillCalls(last.saidAt, now)) return null
  const waits = last.openPrompt && (!last.promptFor || last.promptFor === viewerId)
  const heard = last.role === 'user' || last.read?.messageId === last.messageId || (last.read !== null && last.saidAt <= last.read.at)
  return {
    messageId: last.messageId,
    saidAt: last.saidAt,
    waits,
    ...(last.read && { unread: heard ? null : last.messageType === 'error' ? ('failed' as const) : ('answered' as const) }),
  }
}
