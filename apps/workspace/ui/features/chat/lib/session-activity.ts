import { NOTICE_MESSAGE_TYPES } from '@/lib/conversations/notice-message-types'
import { isLiveStatus, runDisplayStatus } from '@/lib/runs/run-vocabulary'
import type { ChatMessage, Conversation } from '../types'

const NOTICES: ReadonlySet<ChatMessage['messageType']> = new Set(NOTICE_MESSAGE_TYPES)

export const isEmptyChat = ({
  messages,
  contentLocked,
  startedByAgent,
}: Pick<Conversation, 'messages' | 'contentLocked' | 'startedByAgent'>): boolean =>
  !contentLocked && !startedByAgent && messages.every((message) => NOTICES.has(message.messageType))

const isLiveRunMessage = (message: ChatMessage): boolean =>
  Boolean(message.runLedger && isLiveStatus(runDisplayStatus(message.runLedger)))

export const liveRunMessages = (messages: ChatMessage[]): ChatMessage[] =>
  messages.filter(isLiveRunMessage)

export const hasLiveRun = (messages: ChatMessage[]): boolean => messages.some(isLiveRunMessage)

export const hasFinishedRun = (messages: ChatMessage[]): boolean =>
  messages.some((message) => message.runLedger && runDisplayStatus(message.runLedger) === 'done')
