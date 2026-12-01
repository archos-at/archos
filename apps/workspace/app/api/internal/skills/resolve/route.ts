import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { resolveSkillsForAgent } from '@/lib/skills/service'
import { resolveQuerySchema } from '@/lib/skills/types'

export const GET = internalApiRoute(
  'Skill Resolve',
  async ({ request }) => {
    const { organization_id, project_id, user_id, agent } = parseQuery(request, resolveQuerySchema)
    if (!organization_id) {
      return withPlatformAccess('skill resolve without an organization: the platform skills every office has', () =>
        resolveSkillsForAgent(null, agent ?? undefined),
      )
    }
    return withTenant({ organizationId: organization_id, userId: user_id ?? null }, () =>
      resolveSkillsForAgent(organization_id, agent ?? undefined, {
        userId: user_id ?? null,
        projectId: project_id ?? null,
      })
    )
  },
  { tenancy: { fromPayload: 'the organization id from query.organization_id; without one, platform skills only' } }
)
