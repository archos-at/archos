import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { currentActingSession } from '@/lib/agent-api/acting-session'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { putPlatformSkillFiles } from '@/lib/skills/platform-service'
import { putPlatformSkillFilesSchema } from '@/lib/skills/types'

type Params = { skillId: string }

export const PUT = platformApiRoute<Params>(
  async ({ request, params, session }) => {
    const input = await parseJsonBody(request, putPlatformSkillFilesSchema)
    requirePersonDecision('Changing the files of a platform skill')
    return putPlatformSkillFiles(
      params.skillId,
      input,
      { userId: session.userId, email: session.email ?? null },
      { viaAgent: currentActingSession() !== undefined },
    )
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
