import 'server-only'
import { randomUUID } from 'node:crypto'
import { isAuthzRefusal } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findConversationInOrg, insertConversation, insertMessages } from '@/lib/conversations/repository'
import type { PlanCheckRow } from '@/lib/db/schema/plan-checks'
import { chatSocketUrl, runHeadlessTurn, type HeadlessUserMessage } from '@/lib/turns/headless-turn'
import { HEADLESS_MODE_HEADERS } from '@/lib/turns/headless-mode'
import { resolveTurnContext, TurnBudgetExhaustedError } from '@/lib/turns/turn-context'
import { socketTurnHeaders } from '@/lib/turns/turn-headers.js'

export const RUN_REQUIRES = ['user_message.trigger', 'user_message.if_idle'] as const

const MAX_TITLE = 200

export type HandOffOutcome =
  | { kind: 'started'; check: PlanCheckRow }
  | { kind: 'taken' }
  | { kind: 'failed'; reason: string; budget: boolean }

export interface HandOffRequest {
  session: AuthorizedSession
  check: PlanCheckRow
  claim: (conversationId: string) => Promise<PlanCheckRow | null>
  release: () => Promise<unknown>
  message: string
  conversationTitle: string
}

export type HandOff = (request: HandOffRequest) => Promise<HandOffOutcome>

const newConversationId = (): string => `s_${randomUUID().replace(/-/g, '_')}`

async function conversationFor(request: HandOffRequest): Promise<string> {
  const { session, check } = request
  if (check.conversationId) {
    const conversation = await findConversationInOrg(check.conversationId, session.organizationId)
    const reusable =
      conversation !== null &&
      !conversation.deletedAt &&
      conversation.projectId === check.projectId &&
      conversation.createdBy === session.userId
    if (reusable) return conversation.id
  }
  const id = newConversationId()
  await insertConversation({
    id,
    organizationId: session.organizationId,
    createdBy: session.userId,
    title: request.conversationTitle.slice(0, MAX_TITLE),
    projectId: check.projectId,
  })
  return id
}

export function runMessage(input: {
  checkId: string
  conversationId: string
  text: string
  authorName: string | null
}): HeadlessUserMessage {
  return {
    type: 'user_message',
    conversation_id: input.conversationId,
    message_id: input.checkId,
    text: input.text,
    author_name: input.authorName,
    trigger: { kind: 'plan_check', event_id: input.checkId, annotation_id: null },
    reasoning_effort: 'high',
    if_idle: true,
  }
}

export async function handOffRun(request: HandOffRequest): Promise<HandOffOutcome> {
  const { session, check } = request
  const conversationId = await conversationFor(request)
  const claimed = await request.claim(conversationId)
  if (!claimed) return { kind: 'taken' }
  const fail = async (reason: string, budget = false): Promise<HandOffOutcome> => {
    await request.release()
    return { kind: 'failed', reason, budget }
  }

  let context: Awaited<ReturnType<typeof resolveTurnContext>>
  try {
    context = await resolveTurnContext(session, { projectId: check.projectId, conversationId, kind: 'headless' })
  } catch (error) {
    if (error instanceof TurnBudgetExhaustedError) return fail(`budget: ${error.message}`, true)
    if (isAuthzRefusal(error)) return fail('You may no longer chat in this project.')
    throw error
  }
  const secret = process.env.INTERNAL_API_TOKEN
  if (!secret) return fail('This deployment cannot sign a turn (INTERNAL_API_TOKEN).')
  let url: string
  try {
    url = chatSocketUrl(conversationId)
  } catch {
    return fail('This deployment has no chat service configured.')
  }

  await insertMessages([
    {
      id: check.id,
      conversationId,
      role: 'user',
      authorUserId: session.userId,
      content: request.message,
      metadata: { messageType: 'user', planCheck: { checkId: check.id, title: check.title } },
    },
  ])
  const outcome = await runHeadlessTurn({
    url,
    conversationId,
    projectId: context.projectId,
    headers: { ...socketTurnHeaders(context, { issuedAt: Date.now(), secret }), ...HEADLESS_MODE_HEADERS },
    message: runMessage({ checkId: check.id, conversationId, text: request.message, authorName: session.name }),
    requires: RUN_REQUIRES,
  })
  switch (outcome.kind) {
    case 'started':
    case 'duplicate':
      return { kind: 'started', check: claimed }
    case 'busy':
      return fail('The agent is still answering in this conversation; start again in a moment.')
    case 'refused':
      return fail(outcome.reason)
    case 'rejected':
      return fail(`rejected: ${outcome.code}`)
    case 'unavailable':
      return fail(`The agent could not be reached: ${outcome.reason}`)
  }
}
