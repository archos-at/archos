import { and, eq, ne } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { deletionQueue } from '@/lib/db/schema/deletion-queue'

export async function wasConversationDeleted(conversationId: string, organizationId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: deletionQueue.id })
    .from(deletionQueue)
    .where(
      and(
        eq(deletionQueue.entityType, 'conversation'),
        eq(deletionQueue.entityId, conversationId),
        eq(deletionQueue.organizationId, organizationId),
        ne(deletionQueue.status, 'restored'),
      ),
    )
    .limit(1)
  return row !== undefined
}
