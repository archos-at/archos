import { promptAnsweredBy } from '@/lib/turns/reply-turn'
import type { ChatMessage } from '../types'
import { isUnsavedMessage } from './unsaved-chats'

const messageTime = (message: ChatMessage): number => {
  const value = message.timestamp
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isNaN(time) ? 0 : time
}

const compareThreadOrder = (a: ChatMessage, b: ChatMessage): number => {
  const byTime = messageTime(a) - messageTime(b)
  if (byTime !== 0) return byTime
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

const landedConfidenceOf = (message: ChatMessage): Partial<ChatMessage> => ({
  answerConfidence: message.answerConfidence,
  answerConfidenceCappedReason: message.answerConfidenceCappedReason,
  answerConfidenceVersion: message.answerConfidenceVersion,
  confidenceCheck: message.confidenceCheck,
  confidencePending: undefined,
})

const withServerDecisions = (local: ChatMessage, remote: ChatMessage): Partial<ChatMessage> => {
  const cards = { ...remote.cardInteractions, ...local.cardInteractions }
  const stages = { ...remote.stages, ...local.stages }
  return {
    ...(Object.keys(cards).some((key) => !local.cardInteractions?.[key]) && { cardInteractions: cards }),
    ...((Object.keys(stages) as (keyof typeof stages)[]).some((key) => !local.stages?.[key]) && { stages }),
    ...(remote.isPromptResponded &&
      !local.isPromptResponded && {
        isPromptResponded: true,
        promptResponse: remote.promptResponse,
        promptRespondedAt: remote.promptRespondedAt,
      }),
    ...(remote.sourceDeletedAt && !local.sourceDeletedAt && { sourceDeletedAt: remote.sourceDeletedAt }),
    ...(local.confidencePending && !remote.confidencePending && remote.confidenceCheck && landedConfidenceOf(remote)),
  }
}

const withServerFacts = (local: ChatMessage, remote: ChatMessage): ChatMessage => {
  if (remote.erasedAt && !local.erasedAt) return remote
  const patch: Partial<ChatMessage> = withServerDecisions(local, remote)

  if (messageTime(remote) !== messageTime(local)) patch.timestamp = remote.timestamp
  if (remote.authorUserId && remote.authorUserId !== local.authorUserId) {
    patch.authorUserId = remote.authorUserId
  }
  if (remote.authorName && remote.authorName !== local.authorName)
    patch.authorName = remote.authorName
  if (remote.authorAvatarUrl && remote.authorAvatarUrl !== local.authorAvatarUrl) {
    patch.authorAvatarUrl = remote.authorAvatarUrl
  }
  if (remote.mentions && !local.mentions) patch.mentions = remote.mentions
  if (remote.addressees && !local.addressees) patch.addressees = remote.addressees
  if ((remote.thinkingSteps?.length ?? 0) > (local.thinkingSteps?.length ?? 0)) patch.thinkingSteps = remote.thinkingSteps
  if (remote.runLedger && (!local.runLedger || remote.runLedger.updatedAt > local.runLedger.updatedAt)) {
    patch.runLedger = remote.runLedger
  }

  return Object.keys(patch).length === 0 ? local : { ...local, ...patch }
}

export const askedBeforeTurn = (
  remote: ChatMessage[],
  local: ChatMessage[],
  { conversationId, turnId }: { conversationId: string; turnId: string }
): ChatMessage[] => {
  const question = local.find((message) => message.id === turnId) ?? promptAnsweredBy(local, conversationId, turnId)
  if (!question) return remote
  const asked = messageTime(remote.find((message) => message.id === question.id) ?? question)
  return remote.filter((message) => message.id !== question.id && messageTime(message) < asked)
}

const placedBehindTheMessageBefore = (local: ChatMessage[], reconciled: ChatMessage[]): ChatMessage[] => {
  const fromServer = new Map(reconciled.map((message) => [message.id, message]))
  let before = -1
  return local.flatMap((message) => {
    const known = fromServer.get(message.id)
    const time = known ? messageTime(known) : Math.max(messageTime(message), before + 1)
    before = time
    if (known) return []
    return time === messageTime(message) ? message : { ...message, timestamp: new Date(time) }
  })
}

export const mergeRemoteMessages = (
  local: ChatMessage[],
  remote: ChatMessage[],
  replace: boolean
): { messages: ChatMessage[]; added: boolean } => {
  const localById = new Map(local.map((message) => [message.id, message]))

  let changed = false
  let added = false
  const reconciled = remote.map((message) => {
    const existing = localById.get(message.id)
    if (!existing) {
      changed = true
      added = true
      return message
    }
    const merged = withServerFacts(existing, message)
    if (merged !== existing) changed = true
    return merged
  })

  const remoteIds = new Set(remote.map((message) => message.id))
  const localOnly = local.filter((message) => !remoteIds.has(message.id))

  const newestRemoteTime = remote.reduce(
    (newest, message) => Math.max(newest, messageTime(message)),
    0
  )
  const keptLocalOnly =
    replace && remote.length > 0
      ? localOnly.filter(
          (message) => message.isStreaming || isUnsavedMessage(message.id) || messageTime(message) >= newestRemoteTime
        )
      : localOnly
  if (keptLocalOnly.length !== localOnly.length) changed = true

  if (!changed) return { messages: local, added: false }

  const kept = new Set(keptLocalOnly.map((message) => message.id))
  const placed = placedBehindTheMessageBefore(local, reconciled).filter((message) => kept.has(message.id))
  return { messages: [...reconciled, ...placed].sort(compareThreadOrder), added }
}
