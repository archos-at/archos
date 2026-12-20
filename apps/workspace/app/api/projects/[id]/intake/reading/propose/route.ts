import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { proposeIntakeBuilding } from '@/lib/project-intake/proposal-service'
import { type InternalIntakeProposeResponse, intakeReadingProposeRequestSchema } from '@/lib/project-intake/types'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }): Promise<InternalIntakeProposeResponse> => {
    const { jobId, name, evidence, values } = await parseJsonBody(request, intakeReadingProposeRequestSchema)
    return proposeIntakeBuilding(session, params.id, jobId, { name, evidence, values })
  },
  {
    authz: {
      enforcedBy: 'proposeIntakeBuilding (requireCurrentReading: project:view, and the reading’s jobId)',
    },
  }
)
