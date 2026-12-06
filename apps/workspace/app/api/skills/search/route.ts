import { apiRoute, parseQuery } from '@/lib/api/handler'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { searchSkills } from '@/lib/skills/service'
import { skillSearchQuerySchema } from '@/lib/skills/types'

export const GET = apiRoute(
  async ({ session, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    const { query, limit, projectId } = parseQuery(request, skillSearchQuerySchema)
    return searchSkills(session, query, limit, projectId)
  },
  {
    authz: {
      enforcedBy:
        'searchSkills (org member: reading a procedure is use, not administration; with projectId, authorize project:view)',
    },
  }
)
