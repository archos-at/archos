import { NextResponse } from 'next/server'
import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { requireConversationKeepsMemory } from '@/lib/conversations/temporary'
import { offsetPageOf } from '@/lib/api/offset-page'
import {
  clearPersonalMemory,
  createPersonalMemoryItem,
  listPersonalMemory,
  listPersonalMemoryTopics,
  personalListFilter,
  type NewPersonalNote,
} from '@/lib/personal-memory/service'
import {
  agentPersonalMemorySchema,
  createPersonalMemorySchema,
  listPersonalMemoryQuerySchema,
} from '@/lib/personal-memory/wire'

const WHY = 'the caller’s own notes, keyed to session.userId and held by row-level security on the person'

export const GET = apiRoute(
  async ({ session, request }) => {
    const query = parseQuery(request, listPersonalMemoryQuerySchema)
    const owner = { organizationId: session.organizationId, userId: session.userId }
    const [page, topics] = await Promise.all([
      listPersonalMemory(owner, offsetPageOf(query), await personalListFilter(owner, query)),
      listPersonalMemoryTopics(owner),
    ])
    return { ...page, topics }
  },
  { authz: { sessionOnly: true, why: WHY } }
)

async function noteOfAgent(request: Request, organizationId: string): Promise<NewPersonalNote> {
  const input = await parseJsonBody(request, agentPersonalMemorySchema)
  const turn = actingTurn()
  await requireConversationKeepsMemory(turn?.conversationId, organizationId)
  return {
    ...input,
    sourceConversationId: turn?.conversationId ?? null,
    sourceMessageId: turn?.answerMessageId ?? null,
  }
}

export const POST = apiRoute(
  async ({ session, request }) => {
    const note: NewPersonalNote = actingReaderIsAgent()
      ? await noteOfAgent(request, session.organizationId)
      : { ...(await parseJsonBody(request, createPersonalMemorySchema)), provenanceType: 'user' }
    const { item, created } = await createPersonalMemoryItem(
      { organizationId: session.organizationId, userId: session.userId },
      note
    )
    return NextResponse.json({ item, created }, { status: created ? 201 : 200 })
  },
  { authz: { sessionOnly: true, why: WHY } }
)

export const DELETE = apiRoute(
  async ({ session }) => {
    const removed = await clearPersonalMemory({ organizationId: session.organizationId, userId: session.userId })
    return { removed }
  },
  { authz: { sessionOnly: true, why: WHY } }
)
