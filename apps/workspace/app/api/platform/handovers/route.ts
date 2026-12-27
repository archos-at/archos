import { platformApiRoute } from '@/lib/api/platform-handler'
import { handoversOf } from '@/lib/agent-api/handover'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'

export const GET = platformApiRoute(async ({ session }) => handoversOf(session.userId), {
  permission: PLATFORM_PERMISSIONS.settingsView,
})
