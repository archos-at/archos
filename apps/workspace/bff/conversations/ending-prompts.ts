import 'server-only'
import { and, desc, eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { messages } from '@/lib/db/schema/messages'

const PROMPTS_READ = 200

export interface EndingPrompt {
  messageId: string
  interactionId: string
}

/** The questions and approvals a turn ended on to wait for a reply, newest first. */
export async function listEndingPrompts(organizationId: string, conversationId: string): Promise<EndingPrompt[]> {
  const interactionId = sql<string>`${messages.metadata} #>> '{prompt,promptId}'`
  return getDb()
    .select({ messageId: messages.id, interactionId })
    .from(messages)
    .where(
      and(
        eq(messages.organizationId, organizationId),
        eq(messages.conversationId, conversationId),
        sql`${interactionId} IS NOT NULL`,
        sql`${messages.metadata} #>> '{prompt,promptParentId}' IS NULL`
      )
    )
    .orderBy(desc(messages.receivedSeq))
    .limit(PROMPTS_READ)
}
