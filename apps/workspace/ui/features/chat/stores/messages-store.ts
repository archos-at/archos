import type { TurnView } from '@/lib/turns/turn-fold'
import type { UnseenEnd } from '@/lib/turns/conversation-activity'
import type { DraftMention } from '@/lib/mentions/mention-text'
import type { ComposerExcerpt, ComposerPrefill } from '../types'
import type { ChatSendFn, MessagesStateCreator } from './messages-slice-types'
import { createTurnActions } from './turn-actions'
import { createConversationActions } from './conversation-actions'
import { createComposerActions } from './composer-actions'
import { sideOfThisPage } from '@/components/shell/org-sections'

export type { ChatSendFn, MessagesSlice } from './messages-slice-types'
export { registerStopStreamingHandler } from './turn-actions'
export { mergeRemoteMessages } from '../lib/remote-message-merge'
export { conversationActivity, runningTurnIn, turnStateFor } from '../lib/turn-selectors'

export const initialMessagesState = {
  isStreaming: false,
  isLoading: false,
  currentUserMessageId: null as string | null,
  currentTurnStartedAt: null as number | null,
  turns: {} as Record<string, TurnView>,
  unseenAnswers: {} as Record<string, UnseenEnd>,
  projectId: null as string | null,
  lastChatBySide: {} as Record<string, string>,
  composerPrefill: null as ComposerPrefill | null,
  composerSubject: null,
  composerSubjectSide: undefined as string | null | undefined,
  composerTemporary: false,
  composerExcerpt: null as ComposerExcerpt | null,
  composerDrafts: {} as Record<string, string>,
  composerMentions: {} as Record<string, DraftMention[]>,
  chatSendFn: null as ChatSendFn | null,
}

export const createMessagesSlice: MessagesStateCreator = (set, get) => ({
  ...initialMessagesState,
  ...createTurnActions(set, get),
  ...createConversationActions(set, get),
  ...createComposerActions(set, get, sideOfThisPage),
})
