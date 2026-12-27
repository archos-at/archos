import { NextResponse } from 'next/server'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getCitationHealth } from '@/lib/citations/service'
import { requireQualityScope } from '@/lib/quality/requested-scope'

export const GET = platformApiRoute(
  async ({ request }) => {
    const scope = requireQualityScope(new URL(request.url).searchParams)
    const snapshot = await getCitationHealth(scope)
    return NextResponse.json(snapshot)
  },
  { permission: PLATFORM_PERMISSIONS.organizationsView }
)
