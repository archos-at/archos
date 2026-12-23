import 'server-only'
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { actingOwnShelfReadable, actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { getDb } from '@/lib/db'
import { conversations } from '@/lib/db/schema/conversations'
import { withTenant } from '@/lib/db/tenant-context'

export interface MarkedChat {
  createdBy: string
  personalShelfUsedAt: Date | null
  connectorsUsedAt: Date | null
}

export function hidesPersonalUseFromAgent(chat: MarkedChat, userId: string): boolean {
  if (!actingReaderIsAgent()) return false
  if (chat.connectorsUsedAt) return true
  if (!chat.personalShelfUsedAt) return false
  return !(chat.createdBy === userId && actingOwnShelfReadable())
}

export async function personalUseChatsHiddenFromAgent(
  organizationId: string,
  userId: string,
  conversationIds: readonly string[],
): Promise<Set<string>> {
  if (!actingReaderIsAgent() || conversationIds.length === 0) return new Set()
  const rows = await withTenant({ organizationId, userId }, () =>
    getDb()
      .select({
        id: conversations.id,
        createdBy: conversations.createdBy,
        personalShelfUsedAt: conversations.personalShelfUsedAt,
        connectorsUsedAt: conversations.connectorsUsedAt,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.organizationId, organizationId),
          inArray(conversations.id, [...new Set(conversationIds)]),
          or(isNotNull(conversations.personalShelfUsedAt), isNotNull(conversations.connectorsUsedAt)),
        ),
      ),
  )
  return new Set(rows.filter((row) => hidesPersonalUseFromAgent(row, userId)).map((row) => row.id))
}
