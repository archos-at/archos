import { apiRoute, parseQuery } from '@/lib/api/handler'
import { designSystemResolveQuerySchema } from '@/lib/document-design/design-system-wire'
import { resolveProjectDesignSystem } from '@/lib/document-design/service'

export const GET = apiRoute(
  async ({ session, request }) => resolveProjectDesignSystem(session, parseQuery(request, designSystemResolveQuerySchema)),
  {
    authz: {
      enforcedBy:
        'resolveProjectDesignSystem (org member; with projectId, authorize project:view; only the session’s organization is resolved)',
    },
  },
)
