import 'server-only'
import { z } from 'zod'
import { parseWireEvent, type WireEvent } from '@/adapters/api/wire-v2'
import { NotFoundError } from '@/lib/api/errors'
import { sanitizeThinkingSteps, type StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { sanitizePromptDetail } from '@/lib/conversations/message-prompt'
import {
  findConversationInOrg,
  findMessageInConversation,
  listMessagesForConversation,
  mergeMessageMetadata,
} from '@/lib/conversations/repository'
import type { Message } from '@/lib/db/schema/messages'
import { questionOfTurn, withTurnSteps, type ThreadMessage } from './reply-turn'
import { closeSteps, foldTurnEvents, initialTurnView } from './turn-fold'

export const MAX_TURN_STEP_FRAMES = 7200

export const internalTurnStepsSchema = z
  .object({
    organizationId: z.string().min(1),
    frames: z.array(z.unknown()).max(MAX_TURN_STEP_FRAMES),
    interrupted: z.literal(true).optional(),
  })
  .strict()

export function foldedTurnSteps(conversationId: string, turnId: string, frames: readonly unknown[]): StoredThinkingStep[] {
  const events = frames
    .map(parseWireEvent)
    .filter((event): event is WireEvent => event !== null && event.turn_id === turnId)
    .sort((a, b) => a.seq - b.seq)
    .filter((event, index, sorted) => index === 0 || event.seq !== sorted[index - 1]!.seq)
    .map((event, index) => ({ ...event, seq: index + 1 }))
  const view = foldTurnEvents(initialTurnView(turnId, conversationId), events)
  if (!view) return []
  const steps = closeSteps(view.steps)
  return view.stepOrder.map((id) => steps[id]!)
}

const inThread = (row: Message): ThreadMessage => {
  const prompt = sanitizePromptDetail((row.metadata as Record<string, unknown> | null)?.prompt)
  return { id: row.id, role: row.role, ...(prompt?.promptId && { ...prompt, messageType: 'prompt' }) }
}

async function questionIdOf(conversationId: string, turnId: string): Promise<string> {
  const asked = await findMessageInConversation(conversationId, turnId)
  const question = asked ?? questionOfTurn((await listMessagesForConversation(conversationId)).map(inThread), conversationId, turnId)
  if (question?.role !== 'user') throw new NotFoundError()
  return question.id
}

const storedStepsOf = (metadata: Record<string, unknown>): StoredThinkingStep[] => {
  const provenance = metadata.provenance as { thinkingSteps?: unknown } | undefined
  return sanitizeThinkingSteps(provenance?.thinkingSteps) ?? []
}

export async function recordTurnSteps(
  organizationId: string,
  conversationId: string,
  turnId: string,
  frames: readonly unknown[],
  interrupted = false
): Promise<{ stored: number }> {
  const conversation = await findConversationInOrg(conversationId, organizationId)
  if (!conversation) throw new NotFoundError()
  const questionId = await questionIdOf(conversationId, turnId)
  const thinkingSteps = sanitizeThinkingSteps(foldedTurnSteps(conversationId, turnId, frames))
  if (!thinkingSteps && !interrupted) return { stored: 0 }
  const withThisTurn = (current: Record<string, unknown>) => ({
    provenance: {
      ...(thinkingSteps && { thinkingSteps: withTurnSteps(storedStepsOf(current), thinkingSteps, { turnId, questionId }) }),
      ...(interrupted && { interrupted }),
    },
  })
  const row: Message | null = await mergeMessageMetadata(conversationId, questionId, withThisTurn, ['provenance'])
  if (!row) throw new NotFoundError()
  return { stored: thinkingSteps?.length ?? 0 }
}
