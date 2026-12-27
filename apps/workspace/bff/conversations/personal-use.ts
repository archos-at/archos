import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { isSoloAudience } from '@/lib/conversation-context/types'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { conversations } from '@/lib/db/schema/conversations'
import { personalConversationHidden } from './repository'
import { lockConversationAudience, readConversationAudience } from './restricted-use-repository'

export interface PersonalUse {
  shelf: boolean
  connectors: boolean
}

export interface OwnedPersonalUse extends PersonalUse {
  ownerId: string | null
}

const NOTHING_PERSONAL: PersonalUse = { shelf: false, connectors: false }

async function readPersonalUse(
  executor: DbExecutor,
  organizationId: string,
  conversationId: string,
): Promise<(PersonalUse & { ownerId: string }) | null> {
  const [row] = await executor
    .select({
      shelfUsedAt: conversations.personalShelfUsedAt,
      connectorsUsedAt: conversations.connectorsUsedAt,
      createdBy: conversations.createdBy,
    })
    .from(conversations)
    .where(and(eq(conversations.organizationId, organizationId), eq(conversations.id, conversationId)))
    .limit(1)
  return row ? { ownerId: row.createdBy, shelf: row.shelfUsedAt !== null, connectors: row.connectorsUsedAt !== null } : null
}

export async function personalUse(
  organizationId: string,
  conversationId: string,
  executor: DbExecutor = getDb(),
): Promise<PersonalUse> {
  const used = await readPersonalUse(executor, organizationId, conversationId)
  return used ? { shelf: used.shelf, connectors: used.connectors } : NOTHING_PERSONAL
}

/** Null for a chat that read nothing personal. One the caller may not see counts as one that read somebody's shelf. */
export async function personalUseOf(organizationId: string, conversationId: string): Promise<OwnedPersonalUse | null> {
  const used = await readPersonalUse(getDb(), organizationId, conversationId)
  if (!used) return (await personalConversationHidden(conversationId)) ? { ownerId: null, shelf: true, connectors: false } : null
  return used.shelf || used.connectors ? used : null
}

export interface PersonalUseRequest {
  organizationId: string
  conversationId: string
  userId: string
}

export async function lockOwnersChat(
  tx: DbExecutor,
  { organizationId, conversationId, userId }: PersonalUseRequest,
): Promise<{ projectId: string | null } | null> {
  await lockConversationAudience(tx, organizationId, conversationId)
  const audience = await readConversationAudience(tx, organizationId, conversationId)
  if (!audience.exists || audience.unplaced || !isSoloAudience(audience, userId)) return null
  return { projectId: audience.projectId }
}

const MARKS = { shelf: 'personalShelfUsedAt', connectors: 'connectorsUsedAt' } as const satisfies Record<keyof PersonalUse, string>

export async function markPersonalUse(
  tx: DbExecutor,
  organizationId: string,
  conversationId: string,
  used: keyof PersonalUse,
): Promise<void> {
  const mark = MARKS[used]
  await tx
    .update(conversations)
    .set({ [mark]: sql`now()` })
    .where(and(eq(conversations.organizationId, organizationId), eq(conversations.id, conversationId), isNull(conversations[mark])))
}
