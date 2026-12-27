import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withTenant } from '@/lib/db/tenant-context'
import { resolveDesignSystem } from '@/lib/document-design/resolve'

const designSystemQuerySchema = z.object({
  conversation_id: z.string().trim().min(1).max(128),
})

export const GET = internalApiRoute(
  'Design System',
  async ({ request }) => {
    const context = requireVerifiedContext(request)
    const { conversation_id } = parseQuery(request, designSystemQuerySchema)
    if (context.conversationId !== conversation_id) {
      throw new BadRequestError('conversation_id does not match the request context envelope')
    }
    const served = await withTenant({ organizationId: context.organizationId, userId: context.userId }, () =>
      resolveDesignSystem({ organizationId: context.organizationId, projectId: context.projectId }),
    )
    const etag = `"${served.revision}"`
    if (request.headers.get('If-None-Match') === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag } })
    }
    return Response.json(served, { headers: { ETag: etag } })
  },
  { tenancy: { fromPayload: 'the signed request-context envelope, whose conversation must be the one asked for' } },
)
