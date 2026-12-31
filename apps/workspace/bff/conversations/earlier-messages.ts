import 'server-only'
import { requirePinnedSession } from '@/lib/api/internal-envelope'
import { withTenant } from '@/lib/db/tenant-context'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { requireResourceAccess } from '@/lib/sharing/access'
import { runAssignmentMessageId, runIdNamedBy, runMessageId } from '@/lib/tasks/task-thread'
import { MESSAGE_PAGE_MAX } from './conversation-wire'
import type { MessageView } from './message-view'
import { agentMessagesQuery, messagesForAgent } from './messages-for-agent'
import { NOTICE_MESSAGE_TYPES } from './notice-message-types'
import { findConversationInOrg } from './repository'
import { listConversationMessages } from './service'

export interface EarlierMessage {
  role: 'user' | 'assistant'
  text: string
  author: string | null
}

export interface EarlierMessages {
  messages: EarlierMessage[]
  more: boolean
}

const NEWEST: { limit: number; include?: string } = { limit: MESSAGE_PAGE_MAX }
const NOTICES: ReadonlySet<string> = new Set(NOTICE_MESSAGE_TYPES)

function spoken(message: MessageView): EarlierMessage[] {
  const { role, content, authorName } = message
  if ((role !== 'user' && role !== 'assistant') || NOTICES.has(message.messageType) || !content.trim()) return []
  return [{ role, text: content, author: role === 'user' ? authorName : null }]
}

/** The run a chat opened with reaches every turn in its context (`buildConversationRunBlock`), once its result is stored. */
function withoutOpeningRun(messages: MessageView[], conversationId: string): MessageView[] {
  const runId = runIdNamedBy(conversationId)
  if (!runId) return messages
  const result = runMessageId(runId)
  if (!messages.some((message) => message.id === result)) return messages
  const opening = new Set([runAssignmentMessageId(runId), result])
  return messages.filter((message) => !opening.has(message.id))
}

export async function earlierMessages(
  context: VerifiedRequestContext,
  conversationId: string,
  beforeMessageId?: string
): Promise<EarlierMessages> {
  const { organizationId, userId } = context
  const session = await requirePinnedSession(context)
  return withTenant({ organizationId, userId }, async () => {
    const conversation = await findConversationInOrg(conversationId, organizationId)
    if (!conversation || conversation.deletedAt) return { messages: [], more: false }
    await requireResourceAccess(session, 'conversation', conversationId, 'viewer', { unavailableWhenUnread: true })
    const page = await messagesForAgent(
      await listConversationMessages(session, conversationId, agentMessagesQuery(NEWEST)),
      conversationId,
      organizationId
    )
    const asked = page.messages.findIndex((message) => message.id === beforeMessageId)
    const earlier = asked < 0 ? page.messages : page.messages.slice(0, asked)
    return { messages: withoutOpeningRun(earlier, conversationId).flatMap(spoken), more: page.nextCursor !== null }
  })
}
