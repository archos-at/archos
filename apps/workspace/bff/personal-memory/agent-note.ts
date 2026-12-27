import 'server-only'
import { actingTurn } from '@/lib/agent-api/acting-session'
import { BadRequestError } from '@/lib/api/errors'
import { requireConversationKeepsMemory } from '@/lib/conversations/temporary'
import type { NewPersonalNote } from './service'
import { agentPersonalMemorySchema } from './wire'

export async function personalNoteOfAgent(input: unknown, organizationId: string): Promise<NewPersonalNote> {
  const parsed = agentPersonalMemorySchema.safeParse(input)
  if (!parsed.success) throw new BadRequestError('Invalid request body', parsed.error.issues)
  const turn = actingTurn()
  await requireConversationKeepsMemory(turn?.conversationId, organizationId)
  return { ...parsed.data, sourceConversationId: turn?.conversationId ?? null, sourceMessageId: turn?.answerMessageId ?? null }
}
