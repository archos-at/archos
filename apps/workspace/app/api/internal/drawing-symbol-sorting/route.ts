import { internalApiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withTurnShelves } from '@/lib/conversation-context'
import { withTenant } from '@/lib/db/tenant-context'
import { storeSymbolSorting } from '@/lib/drawing-symbol-sorting/service'
import { storeSymbolSortingRequestSchema } from '@/lib/drawing-symbol-sorting/wire'

export const POST = internalApiRoute(
  'drawing-symbol-sorting',
  async ({ request }) => {
    const context = withTurnShelves(request, requireVerifiedContext(request))
    const body = await parseJsonBody(request, storeSymbolSortingRequestSchema)
    return withTenant({ organizationId: context.organizationId, userId: context.userId }, () =>
      storeSymbolSorting(context, body)
    )
  },
  { tenancy: { fromPayload: 'the signed request-context envelope' } }
)
