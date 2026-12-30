import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { internalApiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { FINISHED_ANSWER_CONTEXT_MAX_AGE_MS, requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withSystemReader } from '@/lib/db/tenant-context'
import { earlierMessages } from '@/lib/conversations/earlier-messages'
import { requireAskerMayStillSave } from '@/lib/conversations/savable-conversation'
import { persistInternalConversationMessages } from '@/lib/conversations/service'
import { endRunAnsweredIn } from '@/lib/tasks/waiting-run'
import { REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'

type Params = { id: string }

const internalMessageSchema = z.object({
  organizationId: z.string().min(1),
  id: z.string().min(1).max(128),
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: z.string(),
  messageType: z.string().min(1).max(64).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string().optional(),
})

const earlierMessagesQuerySchema = z.object({ before: z.string().min(1).max(128).optional() })

export const GET = internalApiRoute<Params>(
  'Internal Earlier Conversation Messages',
  async ({ request, params }) => {
    const context = requireVerifiedContext(request)
    if (context.conversationId && context.conversationId !== params.id) {
      throw new BadRequestError('The conversation does not match the request context envelope')
    }
    const { before } = parseQuery(request, earlierMessagesQuerySchema)
    return earlierMessages(context, params.id, before)
  },
  { tenancy: { fromPayload: 'the verified X-Request-Context envelope' } }
)

export const POST = internalApiRoute<Params>(
  'Internal Conversation Messages',
  async ({ request, params }) => {
    const { organizationId, ...message } = await parseJsonBody(request, internalMessageSchema)
    if (request.headers.has(REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT)) {
      const context = requireVerifiedContext(request, FINISHED_ANSWER_CONTEXT_MAX_AGE_MS)
      if (organizationId !== context.organizationId) {
        throw new BadRequestError('organizationId does not match the request context envelope')
      }
      if (context.conversationId && context.conversationId !== params.id) {
        throw new BadRequestError('The conversation does not match the request context envelope')
      }
      await requireAskerMayStillSave(context, params.id)
    }
    const messages = await withSystemReader(organizationId, 'agent-host', () =>
      persistInternalConversationMessages(organizationId, params.id, [message])
    )
    await withSystemReader(organizationId, 'agent-host', () => endRunAnsweredIn(organizationId, params.id, message))
    return { messages }
  },
  { status: 201, tenancy: { fromPayload: 'body.organizationId' } }
)
