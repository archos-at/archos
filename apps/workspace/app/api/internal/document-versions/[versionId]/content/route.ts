import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { requirePinnedSession, requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withTenant } from '@/lib/db/tenant-context'
import { readVersionForService } from '@/lib/documents/version-content'

type Params = { versionId: string }

const querySchema = z.object({
  organizationId: z.string().min(1),
  conversationId: z.string().min(1),
  userId: z.string().min(1).max(128).optional(),
  answerMessageId: z.guid().optional(),
})

export const GET = internalApiRoute<Params>(
  'document-version-content',
  async ({ request, params }) => {
    const context = requireVerifiedContext(request)
    const { organizationId, conversationId, userId, answerMessageId } = parseQuery(request, querySchema)
    if (organizationId !== context.organizationId || conversationId !== context.conversationId) {
      throw new BadRequestError('organizationId and conversationId must be the request context envelope’s')
    }
    if (userId !== undefined && userId !== context.userId) {
      throw new BadRequestError('userId does not match the request context envelope')
    }
    await requirePinnedSession(context)
    return withTenant({ organizationId, userId: context.userId }, () =>
      readVersionForService(params.versionId, organizationId, conversationId, {
        askerUserId: context.userId,
        answerMessageId: answerMessageId ?? null,
      }),
    )
  },
  {
    tenancy: {
      fromPayload:
        'the signed request-context envelope: ?organizationId and ?conversationId must be its own, and the ' +
        'version must be that conversation’s subject resource.',
    },
  },
)
