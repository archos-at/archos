import type { StateCreator } from 'zustand'
import type { ChatEffort } from '@/lib/reasoning-settings/catalog'
import type { DraftMention } from '@/lib/mentions/mention-text'
import type { WireEvent } from '@/adapters/api/wire-v2'
import type { CardDecision } from '@/features/cards/card-decision'
import type { TurnView } from '@/lib/turns/turn-fold'
import type { UnseenEnd } from '@/lib/turns/conversation-activity'
import type {
  AnswerExcerpt,
  ChatStore,
  ChatMessage,
  ComposerExcerpt,
  ComposerPrefill,
  ComposerSubject,
  ErrorCode,
} from '../types'

export type ChatSendFn = (
  content: string,
  options?: { reasoningEffort?: ChatEffort; answerExcerpt?: AnswerExcerpt; replacesMessageId?: string; appliedChange?: string }
) => void

export type MessagesSlice = {
  isStreaming: boolean
  isLoading: boolean
  currentUserMessageId: string | null
  currentTurnStartedAt: number | null
  turns: Record<string, TurnView>
  unseenAnswers: Record<string, UnseenEnd>
  projectId: string | null
  lastChatBySide: Record<string, string>
  composerPrefill: ComposerPrefill | null
  composerSubject: ComposerSubject | null
  composerSubjectSide: string | null | undefined
  composerTemporary: boolean
  composerExcerpt: ComposerExcerpt | null
  composerDrafts: Record<string, string>
  /** Whom the draft of a chat names, as picked: the text alone holds only their names. */
  composerMentions: Record<string, DraftMention[]>
  chatSendFn: ChatSendFn | null

  applyTurnEvents: (events: readonly WireEvent[]) => void
  beginTurn: (conversationId: string, turnId: string, effort?: ChatEffort) => void
  dropTurn: (turnId: string) => void
  failTurn: (turnId: string) => void
  stopStreaming: () => void
  keepStoppedAnswer: (turnId: string) => void
  noteSteerSent: (turnId: string, steerId: string, text: string, subagentRunId?: string) => void
  deferSteer: (turnId: string, steerId: string) => void
  noteSteerWithdrawing: (turnId: string, steerId: string) => void
  respondToPrompt: (messageId: string, response: string) => void
  addUserMessage: (
    content: string,
    metadata?: {
      messageFiles?: Array<{ id: string; fileName: string }>
      answerExcerpt?: AnswerExcerpt
      replacesMessageId?: string
    },
    conversationId?: string
  ) => ChatMessage
  adoptRunMessage: (conversationId: string, message: ChatMessage) => void
  patchConversationMessage: (
    conversationId: string,
    messageId: string,
    patch: Partial<ChatMessage>
  ) => void
  setCardDecision: (messageId: string, cardKey: string, decision: CardDecision) => void
  addErrorCard: (code: ErrorCode, message?: string, details?: string, conversationId?: string) => void
  dismissErrorCard: (messageId: string) => void
  dismissConnectionErrors: (conversationId?: string) => void
  setProjectId: (projectId: string | null) => void
  enterSide: (projectId: string | null, linkedId?: string | null, startsNewChat?: boolean) => void
  setComposerPrefill: (text: string, mentions?: DraftMention[], subject?: ComposerSubject) => void
  setComposerSubject: (subject: ComposerSubject | null) => void
  setComposerTemporary: (temporary: boolean) => void
  setComposerExcerpt: (excerpt: ComposerExcerpt | null) => void
  replaceComposerText: (text: string, mentions?: DraftMention[]) => void
  askThroughComposer: (text: string, files?: readonly File[]) => void
  consumeComposerPrefill: () => ComposerPrefill | null
  setChatSendFn: (fn: ChatSendFn | null) => void
  retryLastUserMessage: () => void
  sendOrPrefill: (text: string) => void

  insertRemoteMessages: (
    conversationId: string,
    messages: ChatMessage[],
    options?: { replace?: boolean }
  ) => void

  setComposerDraft: (conversationId: string, text: string) => void
  getComposerDraft: (conversationId: string) => string
  setComposerMentions: (conversationId: string, mentions: DraftMention[]) => void
  /** Puts a text that was sent but never used back into the message box of its chat, before what is being written there. */
  returnToComposer: (conversationId: string, text: string, asked?: { byPress: true }) => void
  clearComposerDraft: (conversationId: string) => void
}

export type MessagesStateCreator = StateCreator<
  ChatStore,
  [['zustand/devtools', never]],
  [],
  MessagesSlice
>

export type MessagesSet = Parameters<MessagesStateCreator>[0]
export type MessagesGet = Parameters<MessagesStateCreator>[1]
