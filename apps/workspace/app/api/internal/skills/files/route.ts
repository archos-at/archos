import { z } from 'zod'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { readPublishedSkillFiles } from '@/lib/skills/platform-service'

const filesQuerySchema = z.object({
  skill_id: z.string().trim().guid(),
  revision: z.string().trim().min(1).max(64),
})

export const GET = internalApiRoute(
  'Skill Files',
  async ({ request }) => {
    const { skill_id, revision } = parseQuery(request, filesQuerySchema)
    return readPublishedSkillFiles(skill_id, revision)
  },
  { tenancy: { crossTenant: 'a published platform skill’s files, the same for every office — reads no tenant rows' } }
)
