import { NextResponse } from 'next/server'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { listProfiledConversations } from '@/lib/profiler/service'
import { requireQualityScope } from '@/lib/quality/requested-scope'

export const GET = platformApiRoute(
  async ({ request }) => {
    const params = new URL(request.url).searchParams
    const scope = requireQualityScope(params)
    const result = await listProfiledConversations(scope, {
      query: params.get('q')?.trim() || undefined,
      conversationId: params.get('conversation')?.trim() || undefined,
    })
    return NextResponse.json(result)
  },
  { permission: PLATFORM_PERMISSIONS.organizationsView }
)
