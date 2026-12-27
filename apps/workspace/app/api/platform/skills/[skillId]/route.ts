import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { currentActingSession } from '@/lib/agent-api/acting-session'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { deletePlatformSkill, getPlatformSkill, updatePlatformSkill } from '@/lib/skills/platform-service'
import { patchPlatformSkillSchema } from '@/lib/skills/types'

type Params = { skillId: string }

export const GET = platformApiRoute<Params>(async ({ params }) => getPlatformSkill(params.skillId), {
  permission: PLATFORM_PERMISSIONS.settingsView,
})

export const PATCH = platformApiRoute<Params>(
  async ({ request, params, session }) => {
    const patch = await parseJsonBody(request, patchPlatformSkillSchema)
    requirePersonDecision('Changing a platform skill every office is offered')
    return updatePlatformSkill(
      params.skillId,
      patch,
      { userId: session.userId, email: session.email ?? null },
      { viaAgent: currentActingSession() !== undefined },
    )
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)

export const DELETE = platformApiRoute<Params>(
  async ({ params, session }) => {
    requirePersonDecision('Deleting a platform skill from every office')
    return deletePlatformSkill(params.skillId, { userId: session.userId, email: session.email ?? null })
  },
  { permission: PLATFORM_PERMISSIONS.settingsManage }
)
