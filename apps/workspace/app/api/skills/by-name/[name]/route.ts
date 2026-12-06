import { apiRoute, parseQuery } from '@/lib/api/handler'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { readSkill } from '@/lib/skills/service'
import { skillReachQuerySchema } from '@/lib/skills/types'

type Params = { name: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    return readSkill(session, params.name, parseQuery(request, skillReachQuerySchema).projectId)
  },
  {
    authz: {
      enforcedBy:
        'readSkill (org member: reading a procedure is use, not administration; with projectId, authorize project:view)',
    },
  }
)
