import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { NotFoundError } from '@/lib/api/errors'
import { setHandover } from '@/lib/agent-api/handover'
import { handoverParamsSchema, handoverPutSchema } from '@/lib/agent-api/handover-wire'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'

export const PUT = platformApiRoute(
  async ({ request, session, params }) => {
    const named = handoverParamsSchema.safeParse(params)
    if (!named.success) throw new NotFoundError('There is no such confirmation to hand over.')
    const { handedOver } = await parseJsonBody(request, handoverPutSchema)
    return setHandover(session, named.data.act, handedOver, request)
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage },
)
