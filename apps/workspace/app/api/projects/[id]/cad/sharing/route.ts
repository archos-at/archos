import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { pauseSharing } from '@/lib/cad/states/state-views'
import { cadSharingSchema } from '@/lib/cad/link-wire'

export const PUT = apiRoute<{ id: string }>(
  async ({ session, params, request }) => {
    const { modelId, paused } = await parseJsonBody(request, cadSharingSchema)
    return { models: await pauseSharing(session, params.id, modelId, paused) }
  },
  { authz: { enforcedBy: 'pauseSharing (cad-connector flag + project:documents:write)' } }
)
