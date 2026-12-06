import { apiRoute, parseQuery } from '@/lib/api/handler'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { listInvocableSkills } from '@/lib/skills/service'
import { skillReachQuerySchema } from '@/lib/skills/types'

export const GET = apiRoute(
  async ({ session, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    return listInvocableSkills(session, parseQuery(request, skillReachQuerySchema))
  },
  {
    authz: {
      enforcedBy:
        'listInvocableSkills (org member — invoking is use, not administration; with projectId, authorize project:view)',
    },
  }
)
