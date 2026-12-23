export interface ServerMessageInput {
  id: string
  role: string
  content: string
  createdAt: Date | string
  metadata?: unknown
  authorUserId?: string | null
}
import { SENT_AUTOMATICALLY } from '@/lib/conversations/sent-automatically'
import { sanitizeProvenance } from '@/lib/conversations/message-provenance'
import { sanitizeAnswerMeta } from '@/lib/conversations/message-answer-meta'
import { sanitizeFindings } from '@/lib/conversations/message-findings'
import { sanitizeRetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import { sanitizeQuoteStamps } from '@/lib/conversations/message-quote-stamps'
import { gradeMayStillLand } from '@/lib/conversations/confidence-check'
import { sanitizeStages } from '@/lib/conversations/message-stages'
import { sanitizeQuestions, sanitizePromptOptions } from '@/lib/conversations/message-prompt'
import { sanitizeRunLedger, sanitizeRunTitle } from '@/lib/runs/run-ledger'

import type { ChatMessage, ErrorCardData, FileCardData, MessageType } from '../types'
import { readStoredExcerpt } from './answer-excerpt'
import { validateAnswerCards } from '@/shared/cards/schemas'
import { sanitizeCardInteractions } from '@/features/cards/card-decision'
import { decodeCitations } from './citations'
import { settleStoredConfidence } from './confidence-stage'

const MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'user',
  'assistant',
  'status',
  'prompt',
  'agent_response',
  'file',
  'error',
])

const asMessageType = (value: unknown): MessageType | undefined =>
  typeof value === 'string' && MESSAGE_TYPES.has(value) ? (value as MessageType) : undefined

const asMentions = (value: unknown): ChatMessage['mentions'] | undefined => {
  if (!Array.isArray(value)) return undefined
  const mentions = value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const { targetId, display } = entry as { targetId?: unknown; display?: unknown }
    if (typeof targetId !== 'string' || targetId.length === 0) return []
    return [{ targetId, display: typeof display === 'string' ? display : targetId }]
  })
  return mentions.length > 0 ? mentions : undefined
}

const asAddressees = (value: unknown): ChatMessage['addressees'] | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const { agent, users } = value as { agent?: unknown; users?: unknown }
  if (typeof agent !== 'boolean' || !Array.isArray(users)) return undefined
  return { agent, users: users.filter((user): user is string => typeof user === 'string') }
}

function markedAt(mark: unknown): string | undefined {
  if (typeof mark !== 'object' || mark === null || Array.isArray(mark)) return undefined
  const at = (mark as { at?: unknown }).at
  return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : undefined
}

export const mapServerMessageToChatMessage = (message: ServerMessageInput): ChatMessage | null => {
  const mapped = mapStoredMessage(message)
  return mapped ? settleStoredConfidence(mapped, gradeMayStillLand(mapped.timestamp)) : null
}

const mapStoredMessage = (message: ServerMessageInput): ChatMessage | null => {
  if (message.role !== 'user' && message.role !== 'assistant') return null

  const metadata = (message.metadata ?? {}) as Record<string, unknown>

  const messageType =
    asMessageType(metadata.messageType) ?? (message.role === 'user' ? 'user' : 'agent_response')
  const timestamp = new Date(message.createdAt)
  const citations = decodeCitations(metadata.citations, timestamp)
  const readSources = decodeCitations(metadata.readSources, timestamp)

  return {
    id: String(message.id),
    role: message.role,
    content: message.content,
    timestamp,
    messageType,
    ...(message.authorUserId ? { authorUserId: message.authorUserId } : {}),
    ...(message.role === 'user' && metadata[SENT_AUTOMATICALLY] === true ? { sentAutomatically: true as const } : {}),
    ...(() => {
      const mentions = asMentions(metadata.mentions)
      return mentions ? { mentions } : {}
    })(),
    ...(() => {
      const addressees = asAddressees(metadata.addressees)
      return addressees ? { addressees } : {}
    })(),
    ...(citations ? { citations } : {}),
    ...(readSources ? { readSources } : {}),
    ...(metadata.errorData ? { errorData: metadata.errorData as ErrorCardData } : {}),
    ...(metadata.fileData ? { fileData: metadata.fileData as FileCardData } : {}),
    ...(Array.isArray(metadata.cards) ? { cards: validateAnswerCards(metadata.cards) } : {}),
    ...(() => {
      const answerMeta = sanitizeAnswerMeta(metadata.answerMeta)
      return answerMeta ? { answerMeta } : {}
    })(),
    ...(() => {
      const findings = sanitizeFindings(metadata.findings)
      return findings ? { findings } : {}
    })(),
    ...(() => {
      const ledger = sanitizeRetrievalLedger(metadata.retrieval_ledger)
      return ledger ? { retrievalLedger: ledger } : {}
    })(),
    ...(() => {
      const stamps = sanitizeQuoteStamps(metadata.quote_stamps)
      return stamps ? { quoteStamps: stamps } : {}
    })(),
    ...(() => {
      const runLedger = sanitizeRunLedger(metadata.run_ledger)
      return runLedger ? { runLedger } : {}
    })(),
    ...(() => {
      const runTitle = sanitizeRunTitle(metadata.run_title)
      return runTitle ? { runTitle } : {}
    })(),
    ...(() => {
      const interactions = sanitizeCardInteractions(metadata.cardInteractions)
      return interactions ? { cardInteractions: interactions } : {}
    })(),
    ...(Array.isArray(metadata.enabledDataSources)
      ? { enabledDataSources: metadata.enabledDataSources as string[] }
      : {}),
    ...(Array.isArray(metadata.messageFiles)
      ? { messageFiles: metadata.messageFiles as Array<{ id: string; fileName: string }> }
      : {}),
    ...(() => {
      const answerExcerpt = readStoredExcerpt(metadata.answerExcerpt)
      return answerExcerpt ? { answerExcerpt } : {}
    })(),
    ...(typeof metadata.replacesMessageId === 'string' ? { replacesMessageId: metadata.replacesMessageId } : {}),
    ...(() => {
      const stages = sanitizeStages(metadata.stages)
      return stages ? { stages } : {}
    })(),
    ...(() => {
      const at = markedAt(metadata.sourceDeleted)
      return at ? { sourceDeletedAt: at } : {}
    })(),
    ...(() => {
      const at = markedAt(metadata.sourceRemoved)
      return at ? { erasedAt: at } : {}
    })(),
    ...sanitizeProvenance(metadata.provenance),
    ...restorePrompt(metadata.prompt, metadata.promptState),
  }
}

const restorePrompt = (prompt: unknown, promptState: unknown): Partial<ChatMessage> => {
  const out: Partial<ChatMessage> = {}

  if (typeof prompt === 'object' && prompt !== null && !Array.isArray(prompt)) {
    const detail = prompt as Record<string, unknown>
    if (typeof detail.promptId === 'string') out.promptId = detail.promptId
    if (typeof detail.promptParentId === 'string') out.promptParentId = detail.promptParentId
    if (detail.promptInputType === 'text' || detail.promptInputType === 'choice') {
      out.promptInputType = detail.promptInputType
    }
    const options = sanitizePromptOptions(detail.promptOptions)
    if (options) out.promptOptions = options
    const questions = sanitizeQuestions(detail.promptQuestions)
    if (questions) out.promptQuestions = questions
    if (typeof detail.promptPlaceholder === 'string') {
      out.promptPlaceholder = detail.promptPlaceholder
    }
    if (typeof detail.promptProposalId === 'string') out.promptProposalId = detail.promptProposalId
    if (typeof detail.promptFor === 'string') out.promptFor = detail.promptFor
  }

  if (typeof promptState === 'object' && promptState !== null && !Array.isArray(promptState)) {
    const { response: answer, respondedAt } = promptState as { response?: unknown; respondedAt?: unknown }
    if (typeof answer === 'string' && answer.length > 0) {
      out.promptResponse = answer
      out.isPromptResponded = true
      const at = markedAt({ at: respondedAt })
      if (at) out.promptRespondedAt = at
    }
  }

  return out
}

export const mapServerMessagesToChatMessages = (messages: ServerMessageInput[]): ChatMessage[] =>
  messages
    .map(mapServerMessageToChatMessage)
    .filter((message): message is ChatMessage => message !== null)
