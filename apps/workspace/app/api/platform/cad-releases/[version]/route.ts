import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { rollOut, versionOf } from '@/lib/cad/platform-releases'
import { cadRolloutSchema } from '@/lib/cad/update-wire'

type Params = { version?: string | string[] }

export const PUT = platformApiRoute<Params>(
  async ({ session, request, params }) => {
    const version = versionOf(params)
    const { share } = await parseJsonBody(request, cadRolloutSchema)
    return rollOut(session, request, version, share)
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
