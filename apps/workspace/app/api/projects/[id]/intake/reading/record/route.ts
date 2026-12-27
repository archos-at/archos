import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { recordIntakeValues } from '@/lib/project-intake/service'
import { type InternalIntakeRecordResponse, intakeReadingRecordRequestSchema } from '@/lib/project-intake/types'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }): Promise<InternalIntakeRecordResponse> => {
    const { jobId, values } = await parseJsonBody(request, intakeReadingRecordRequestSchema)
    return recordIntakeValues(session, params.id, jobId, values)
  },
  {
    authz: {
      enforcedBy:
        'recordIntakeValues (requireCurrentReading: project:view, and the reading’s jobId; writeProfile: patchProjectProfile’s project:memory:write or project:edit)',
    },
  }
)
