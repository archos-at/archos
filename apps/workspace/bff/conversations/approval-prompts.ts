import 'server-only'
import { and, desc, eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { messages } from '@/lib/db/schema/messages'

const APPROVALS_READ = 200

export interface ApprovalPrompt {
  messageId: string
  interactionId: string
}

/** The rows a turn ended on to wait for a decision, newest first. */
export async function listApprovalPrompts(organizationId: string, conversationId: string): Promise<ApprovalPrompt[]> {
  const interactionId = sql<string>`${messages.metadata} #>> '{prompt,promptId}'`
  return getDb()
    .select({ messageId: messages.id, interactionId })
    .from(messages)
    .where(
      and(
        eq(messages.organizationId, organizationId),
        eq(messages.conversationId, conversationId),
        sql`${messages.metadata} #>> '{prompt,promptProposalId}' IS NOT NULL`,
        sql`${interactionId} IS NOT NULL`
      )
    )
    .orderBy(desc(messages.receivedSeq))
    .limit(APPROVALS_READ)
}
