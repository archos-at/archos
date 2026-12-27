import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { versionOf, withdraw } from '@/lib/cad/platform-releases'
import { cadWithdrawSchema } from '@/lib/cad/update-wire'

type Params = { version?: string | string[] }

export const POST = platformApiRoute<Params>(
  async ({ session, request, params }) => {
    const version = versionOf(params)
    const { reason } = await parseJsonBody(request, cadWithdrawSchema)
    return withdraw(session, request, version, reason)
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
