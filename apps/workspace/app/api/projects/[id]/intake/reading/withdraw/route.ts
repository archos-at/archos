import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { withdrawIntakeValues } from '@/lib/project-intake/service'
import { type InternalIntakeWithdrawResponse, intakeReadingWithdrawRequestSchema } from '@/lib/project-intake/types'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }): Promise<InternalIntakeWithdrawResponse> => {
    const { jobId, keys } = await parseJsonBody(request, intakeReadingWithdrawRequestSchema)
    return withdrawIntakeValues(session, params.id, jobId, keys)
  },
  {
    authz: {
      enforcedBy:
        'withdrawIntakeValues (requireCurrentReading: project:view, and the reading’s jobId; writeProfile: patchProjectProfile’s project:memory:write or project:edit)',
    },
  }
)
