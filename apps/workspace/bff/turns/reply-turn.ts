import { v5 as uuidv5 } from 'uuid'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { askAnswerMessageId } from './answer-ids'

export interface ThreadMessage {
  id: string
  role: string
  messageType?: string
  promptId?: string
  promptParentId?: string
}

export interface AskedInTurn {
  turnId: string
  interactionId: string
}

/** The turn a reply starts, by the id the agent host gives it too. */
export const replyTurnId = (conversationId: string, { turnId, interactionId }: AskedInTurn): string =>
  uuidv5(`grid:reply:${conversationId}:${turnId}:${interactionId}`, uuidv5.URL)

const replyTurnTo = (conversationId: string, message: ThreadMessage): string | undefined =>
  message.messageType === 'prompt' && message.promptId
    ? replyTurnId(conversationId, { turnId: message.promptParentId ?? message.id, interactionId: message.promptId })
    : undefined

export const promptAnsweredBy = <M extends ThreadMessage>(
  messages: readonly M[],
  conversationId: string,
  turnId: string
): M | undefined => messages.findLast((message) => replyTurnTo(conversationId, message) === turnId)

const turnThatAsked = (before: readonly ThreadMessage[], conversationId: string, prompt: ThreadMessage): string | undefined => {
  if (prompt.promptParentId) return prompt.promptParentId
  const turnIds = before.flatMap((message) => (message.role === 'user' ? message.id : (replyTurnTo(conversationId, message) ?? [])))
  return (
    turnIds.findLast((turnId) => askAnswerMessageId(conversationId, turnId) === prompt.id) ??
    before.findLast((message) => message.role === 'user')?.id
  )
}

export const questionOfTurn = <M extends ThreadMessage>(
  messages: readonly M[],
  conversationId: string,
  turnId: string
): M | undefined => {
  const question = messages.find((message) => message.id === turnId)
  if (question) return question
  const prompt = promptAnsweredBy(messages, conversationId, turnId)
  if (!prompt) return undefined
  const before = messages.slice(0, messages.indexOf(prompt))
  const asked = turnThatAsked(before, conversationId, prompt)
  return asked ? questionOfTurn(before, conversationId, asked) : undefined
}

const renamed = new WeakMap<StoredThinkingStep, StoredThinkingStep>()

const underOwnId = (step: StoredThinkingStep): StoredThinkingStep => {
  const known = renamed.get(step)
  if (known) return known
  const own = { ...step, id: `${step.id}@${step.userMessageId}` }
  renamed.set(step, own)
  return own
}

export const withTurnSteps = (
  held: readonly StoredThinkingStep[] | undefined,
  steps: readonly StoredThinkingStep[],
  turn: { turnId: string; questionId: string }
): StoredThinkingStep[] => {
  const others = (held ?? []).filter((step) => step.userMessageId !== turn.turnId)
  if (others.length === 0) return [...steps]
  if (turn.turnId === turn.questionId) return [...steps, ...others]
  const taken = new Set(others.map((step) => step.id))
  const at = held!.findIndex((step) => step.userMessageId === turn.turnId)
  const own = steps.map((step) => (taken.has(step.id) ? underOwnId(step) : step))
  return at < 0 ? [...others, ...own] : [...others.slice(0, at), ...own, ...others.slice(at)]
}
