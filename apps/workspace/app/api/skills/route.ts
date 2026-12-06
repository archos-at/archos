import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { createSkill, listSkills } from '@/lib/skills/service'
import { createSkillSchema, skillReachQuerySchema } from '@/lib/skills/types'

export const GET = apiRoute(
  async ({ session, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    return listSkills(session, parseQuery(request, skillReachQuerySchema))
  },
  {
    authz: {
      enforcedBy:
        'listSkills (org member; with projectId, authorize project:view; personal skills are the caller’s own only)',
    },
  }
)

export const POST = apiRoute(
  async ({ session, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    const input = await parseJsonBody(request, createSkillSchema)
    const result = await createSkill(session, input)
    return Response.json(result, { status: 201 })
  },
  {
    authz: {
      enforcedBy:
        'createSkill (by scope: organization org:skills:manage; project authorize project:skills:manage; user the caller themself)',
    },
  }
)
