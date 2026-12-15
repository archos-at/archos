import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { forgetPersonalMemoryItem } from '@/lib/personal-memory/service'
import { forgetPersonalMemorySchema } from '@/lib/personal-memory/wire'

export const POST = apiRoute(
  async ({ session, request }) => {
    const { content } = await parseJsonBody(request, forgetPersonalMemorySchema)
    return forgetPersonalMemoryItem({ organizationId: session.organizationId, userId: session.userId }, content)
  },
  { authz: { sessionOnly: true, why: 'the caller’s own notes, keyed to session.userId and held by row-level security on the person' } }
)
