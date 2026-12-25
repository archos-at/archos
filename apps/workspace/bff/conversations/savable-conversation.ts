import 'server-only'
import { ConversationDeletedError, ConversationNotCreatedError, NotFoundError } from '@/lib/api/errors'
import { requirePinnedSession } from '@/lib/api/internal-envelope'
import type { Conversation } from '@/lib/db/schema/conversations'
import { withPlatformAccess, withSystemReader, withTenant } from '@/lib/db/tenant-context'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { requireResourceAccess } from '@/lib/sharing/access'
import { wasConversationDeleted } from './deleted-conversations-repository'
import { findConversationInOrg, findConversationTenancy } from './repository'

export async function requireSavableConversation(organizationId: string, conversationId: string): Promise<Conversation> {
  const conversation = await findConversationInOrg(conversationId, organizationId)
  if (conversation?.deletedAt) throw new ConversationDeletedError()
  if (conversation) return conversation
  if (await wasConversationDeleted(conversationId, organizationId)) throw new ConversationDeletedError()
  const elsewhere = await withPlatformAccess(
    'finished answer: a chat id that is not this office’s is refused, not waited for',
    () => findConversationTenancy(conversationId),
  )
  throw elsewhere ? new NotFoundError() : new ConversationNotCreatedError()
}

export async function requireAskerMayStillSave(context: VerifiedRequestContext, conversationId: string): Promise<void> {
  const { organizationId, userId } = context
  const session = await requirePinnedSession(context)
  await withSystemReader(organizationId, 'agent-host', () => requireSavableConversation(organizationId, conversationId))
  await withTenant({ organizationId, userId }, () =>
    requireResourceAccess(session, 'conversation', conversationId, 'viewer', { unavailableWhenUnread: true }),
  )
}
