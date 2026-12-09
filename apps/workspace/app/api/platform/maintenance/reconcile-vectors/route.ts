import { NextResponse } from 'next/server'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { reconcileDeclarations } from '@/lib/platform/vector-reconcile'

export const POST = platformApiRoute(
  async () => {
    const result = await reconcileDeclarations()
    return NextResponse.json(result)
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
