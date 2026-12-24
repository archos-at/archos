import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { cadReleasesView } from '@/lib/cad/platform-releases'

export const GET = platformApiRoute(async () => cadReleasesView(), { permission: PLATFORM_PERMISSIONS.settingsView })
