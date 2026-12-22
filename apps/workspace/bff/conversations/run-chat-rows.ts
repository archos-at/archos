import 'server-only'
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { conversations } from '@/lib/db/schema/conversations'
import { messages } from '@/lib/db/schema/messages'
import { SENT_AUTOMATICALLY } from './sent-automatically'

export function notARunsOwnChat(): SQL {
  return sql`not (${conversations.startedByAgent} and exists (
    select 1 from messages m
     where m.conversation_id = ${conversations.id}
       and m.organization_id = ${conversations.organizationId}
       and m.metadata ->> ${SENT_AUTOMATICALLY} is not null
  ))`
}

export function notSentAutomatically(): SQL {
  return sql`${messages.metadata} ->> ${SENT_AUTOMATICALLY} IS NULL`
}

export async function findRunChatMessages(
  organizationId: string,
  conversationId: string,
  messageIds: string[],
): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ id: messages.id, content: messages.content })
    .from(messages)
    .where(
      and(
        eq(messages.organizationId, organizationId),
        eq(messages.conversationId, conversationId),
        inArray(messages.id, messageIds),
      ),
    )
  return new Map(rows.map((row) => [row.id, row.content ?? '']))
}
