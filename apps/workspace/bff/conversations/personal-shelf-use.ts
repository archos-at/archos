import 'server-only'
import { getDb } from '@/lib/db'
import { recordAnswerReads } from '@/lib/conversation-context/record'
import type { ConversationDecision } from '@/lib/conversation-context/wire'
import { isPersonalShelfCollectionName, personalShelfCollectionName } from '@/lib/personal-shelf/collection'
import { lockOwnersChat, markPersonalUse, type PersonalUseRequest } from './personal-use'

export interface PersonalShelfUseRequest extends PersonalUseRequest {
  answerMessageId?: string | null
}

export function splitPersonalShelf(collections: readonly string[]): { personal: string[]; others: string[] } {
  return {
    personal: collections.filter(isPersonalShelfCollectionName),
    others: collections.filter((collection) => !isPersonalShelfCollectionName(collection)),
  }
}

export function decisionAllowsPersonalShelf(decision: ConversationDecision | null, request: PersonalShelfUseRequest): boolean {
  return (
    decision !== null &&
    decision.kind === 'chat' &&
    decision.may.personalShelf &&
    decision.organizationId === request.organizationId &&
    decision.userId === request.userId &&
    decision.conversationId === request.conversationId
  )
}

export async function admitPersonalShelf(
  request: PersonalShelfUseRequest,
  collections: readonly string[],
  decision: ConversationDecision | null,
): Promise<string[]> {
  const own = personalShelfCollectionName(request.organizationId, request.userId)
  if (!collections.includes(own) || !decisionAllowsPersonalShelf(decision, request)) return []
  if (request.answerMessageId && decision?.answerMessageId !== request.answerMessageId) return []
  const answerMessageId = decision?.answerMessageId ?? null
  const { organizationId, conversationId } = request
  const admitted = await getDb().transaction(async (tx) => {
    const chat = await lockOwnersChat(tx, request)
    if (!chat || chat.projectId !== null) return false
    if (answerMessageId) {
      const recorded = await recordAnswerReads(tx, organizationId, conversationId, answerMessageId, { personalShelf: true })
      if (!recorded) return false
    }
    await markPersonalUse(tx, organizationId, conversationId, 'shelf')
    return true
  })
  return admitted ? [own] : []
}
