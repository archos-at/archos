import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { deleteSkill, updateSkill } from '@/lib/skills/service'
import { patchSkillSchema } from '@/lib/skills/types'

type Params = { skillId: string }

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    const patch = await parseJsonBody(request, patchSkillSchema)
    return updateSkill(session, params.skillId, patch)
  },
  {
    authz: {
      enforcedBy: 'updateSkill (by the row’s scope: org:skills:manage, project:skills:manage on its project, or its owner)',
    },
  }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    await deleteSkill(session, params.skillId)
  },
  {
    authz: {
      enforcedBy: 'deleteSkill (by the row’s scope: org:skills:manage, project:skills:manage on its project, or its owner)',
    },
  }
)
