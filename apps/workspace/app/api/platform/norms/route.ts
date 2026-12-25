import { NextResponse } from 'next/server'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getNormRegistry } from '@/lib/norms/service'

export const GET = platformApiRoute(
  async () => {
    const registry = await getNormRegistry()
    return NextResponse.json(registry)
  },
  { permission: PLATFORM_PERMISSIONS.settingsView }
)
