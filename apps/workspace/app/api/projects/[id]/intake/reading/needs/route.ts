import { apiRoute, parseQuery } from '@/lib/api/handler'
import { intakeNeeds } from '@/lib/project-intake/service'
import { type InternalIntakeNeedsResponse, intakeReadingNeedsQuerySchema } from '@/lib/project-intake/types'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }): Promise<InternalIntakeNeedsResponse> => {
    const { jobId } = parseQuery(request, intakeReadingNeedsQuerySchema)
    return intakeNeeds(session, params.id, jobId)
  },
  { authz: { enforcedBy: 'intakeNeeds (requireCurrentReading: project:view, and the reading’s jobId)' } }
)
