import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { exportPlatformSkill } from '@/lib/skills/platform-service'

type Params = { skillId: string }

export const GET = platformApiRoute<Params>(
  async ({ params }) => {
    const { fileName, zip } = await exportPlatformSkill(params.skillId)
    return new Response(Buffer.from(zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    })
  },
  { permission: PLATFORM_PERMISSIONS.settingsView }
)
