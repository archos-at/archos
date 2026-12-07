import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { decideProposal } from '@/lib/project-intake/proposal-service'
import { applyBuildingOperation } from '@/lib/project-intake/service'
import { intakeBuildingRequestSchema, type IntakeBuildingResponse } from '@/lib/project-intake/types'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }): Promise<IntakeBuildingResponse> => {
    const { operation } = await parseJsonBody(request, intakeBuildingRequestSchema)
    if (operation.action === 'confirm' || operation.action === 'dismiss') return decideProposal(session, params.id, operation)
    return applyBuildingOperation(session, params.id, operation)
  },
  {
    authz: {
      enforcedBy:
        'applyBuildingOperation and decideProposal (requireProjectAccess project:memory:write or project:edit, then patchProjectProfile’s own gate)',
    },
  }
)
