import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { requireQualityScope } from '@/lib/quality/requested-scope'
import { getQualityScopeOptions } from '@/lib/quality/scope-options'

export const GET = platformApiRoute(
  async ({ request }) => getQualityScopeOptions(requireQualityScope(new URL(request.url).searchParams)),
  { permission: PLATFORM_PERMISSIONS.organizationsView }
)
