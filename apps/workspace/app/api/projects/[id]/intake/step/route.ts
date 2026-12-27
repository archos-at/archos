import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { saveSetupStep } from '@/lib/project-intake/service'
import { setupStepRequestSchema, type SetupStepResponse } from '@/lib/project-intake/types'

type Params = { id: string }

export const PUT = apiRoute<Params>(
  async ({ session, params, request }): Promise<SetupStepResponse> => {
    const { step } = await parseJsonBody(request, setupStepRequestSchema)
    return saveSetupStep(session, params.id, step)
  },
  { authz: { enforcedBy: 'saveSetupStep (requireProjectAccess project:memory:write or project:edit)' } }
)
