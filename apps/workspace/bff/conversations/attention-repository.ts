import 'server-only'
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { conversationReads } from '@/lib/db/schema/conversation-reads'
import { conversations } from '@/lib/db/schema/conversations'
import { messages } from '@/lib/db/schema/messages'
import { SAID_MESSAGE_TYPES, type LastSaid } from './chat-attention'

const FIRST_WORDS = 200

/** The last thing said in each chat, with how far this person has read it. The caller has checked who may see them. */
export async function listLastSaid(
  organizationId: string,
  userId: string,
  conversationIds: readonly string[]
): Promise<Map<string, LastSaid>> {
  if (conversationIds.length === 0) return new Map()
  const db = getDb()
  const messageType = sql<string | null>`${messages.metadata} ->> 'messageType'`
  const last = db
    .select({
      id: messages.id,
      role: messages.role,
      saidAt: messages.createdAt,
      messageType: messageType.as('message_type'),
      openPrompt: sql<boolean>`(${messages.metadata} #>> '{prompt,promptId}') is not null and (${messages.metadata} -> 'promptState') is null`.as('open_prompt'),
      promptFor: sql<string | null>`${messages.metadata} #>> '{prompt,promptFor}'`.as('prompt_for'),
    })
    .from(messages)
    .where(
      and(
        eq(messages.organizationId, conversations.organizationId),
        eq(messages.conversationId, conversations.id),
        or(isNull(messageType), inArray(messageType, [...SAID_MESSAGE_TYPES]))
      )
    )
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(1)
    .as('last_said')
  const rows = await db
    .select({
      conversationId: conversations.id,
      messageId: last.id,
      role: last.role,
      saidAt: last.saidAt,
      messageType: last.messageType,
      openPrompt: last.openPrompt,
      promptFor: last.promptFor,
      readAt: conversationReads.lastReadAt,
      readMessageId: conversationReads.lastReadMessageId,
    })
    .from(conversations)
    .innerJoinLateral(last, sql`true`)
    .leftJoin(
      conversationReads,
      and(
        eq(conversationReads.organizationId, conversations.organizationId),
        eq(conversationReads.conversationId, conversations.id),
        eq(conversationReads.userId, userId)
      )
    )
    .where(and(eq(conversations.organizationId, organizationId), inArray(conversations.id, [...conversationIds])))
  return new Map(
    rows.map(({ conversationId, readAt, readMessageId, ...said }) => [
      conversationId,
      { ...said, read: readAt ? { at: readAt, messageId: readMessageId } : null },
    ])
  )
}

export async function listFirstQuestions(organizationId: string, conversationIds: readonly string[]): Promise<Map<string, string>> {
  if (conversationIds.length === 0) return new Map()
  const rows = await getDb()
    .selectDistinctOn([messages.conversationId], {
      conversationId: messages.conversationId,
      words: sql<string>`left(${messages.content}, ${sql.raw(String(FIRST_WORDS))})`,
    })
    .from(messages)
    .where(
      and(
        eq(messages.organizationId, organizationId),
        inArray(messages.conversationId, [...conversationIds]),
        eq(messages.role, 'user')
      )
    )
    .orderBy(asc(messages.conversationId), asc(messages.createdAt), asc(messages.id))
  return new Map(rows.map((row) => [row.conversationId, row.words]))
}
