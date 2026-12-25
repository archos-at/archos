import { NextResponse } from 'next/server'
import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getNormRegistry, putNormRegistry } from '@/lib/norms/service'
import { putNormRegistryBodySchema } from '@/lib/norms/schemas'

export const GET = platformApiRoute(
  async () => {
    const registry = await getNormRegistry()
    return NextResponse.json(registry)
  },
  { permission: PLATFORM_PERMISSIONS.settingsView }
)

export const PUT = platformApiRoute(
  async ({ request, session }) => {
    const result = await putNormRegistry(session, await parseJsonBody(request, putNormRegistryBodySchema), request)
    return NextResponse.json(result)
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
