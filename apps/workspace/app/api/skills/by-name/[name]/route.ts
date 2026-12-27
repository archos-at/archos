import { apiRoute, parseQuery } from '@/lib/api/handler'
import { requireSkillsEnabled } from '@/lib/authz/feature-flags'
import { readSkill, readSkillFile } from '@/lib/skills/service'
import { skillReadQuerySchema } from '@/lib/skills/types'

type Params = { name: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireSkillsEnabled(session)
    if (gated) return gated
    const { projectId, file } = parseQuery(request, skillReadQuerySchema)
    return file ? readSkillFile(session, params.name, file, projectId) : readSkill(session, params.name, projectId)
  },
  {
    authz: {
      enforcedBy:
        'readSkill / readSkillFile (org member: reading a procedure is use, not administration; with projectId, authorize project:view)',
    },
  }
)
