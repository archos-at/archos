import { BadRequestError } from '@/lib/api/errors'
import { apiRoute } from '@/lib/api/handler'
import { getProjectOverviewWithParts } from '@/lib/projects/overview-parts'
import { projectOverviewQuerySchema } from '@/lib/projects/overview-wire'

export const GET = apiRoute<{ id: string }>(
  async ({ session, params, request }) => {
    const query = projectOverviewQuerySchema.safeParse({ include: new URL(request.url).searchParams.getAll('include') })
    if (!query.success) throw new BadRequestError('Invalid query parameters', query.error.issues)
    return getProjectOverviewWithParts(session, params.id, query.data.include)
  },
  {
    authz: {
      enforcedBy:
        'getProjectOverview (requireProjectAccess project:view); members listProjectMembers (requireProjectAccess project:members:manage)',
    },
  }
)
