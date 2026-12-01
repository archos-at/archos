import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { currentActingSession } from '@/lib/agent-api/acting-session'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { importPlatformSkill } from '@/lib/skills/platform-service'
import { importPlatformSkillSchema } from '@/lib/skills/types'

export const POST = platformApiRoute(
  async ({ request, session }) => {
    const input = await parseJsonBody(request, importPlatformSkillSchema)
    if (input.replace) requirePersonDecision('Replacing the files of a platform skill')
    return importPlatformSkill(
      input,
      { userId: session.userId, email: session.email ?? null },
      { viaAgent: currentActingSession() !== undefined },
    )
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
