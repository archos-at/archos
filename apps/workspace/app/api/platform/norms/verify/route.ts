import { NextResponse } from 'next/server'
import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { verifyNormPointer } from '@/lib/norms/service'
import { verifyNormRequestSchema } from '@/lib/norms/schemas'

export const POST = platformApiRoute(
  async ({ request }) => {
    const result = await verifyNormPointer(await parseJsonBody(request, verifyNormRequestSchema))
    return NextResponse.json(result)
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
