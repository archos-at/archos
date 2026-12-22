import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { requireDevice } from '@/lib/cad/connector-service'
import { piecesWanted } from '@/lib/cad/states/state-service'
import { cadPiecesWantedSchema } from '@/lib/cad/states/state-wire'
import { CAD_CONNECTOR_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    const device = await requireDevice(request)
    await enforceLimit(CAD_CONNECTOR_LIMIT, device.id)
    const { projectKey, hashes } = await parseJsonBody(request, cadPiecesWantedSchema)
    return piecesWanted(device, projectKey, hashes)
  },
  { why: 'a machine has no session: requireDevice checks its token, and requireSharing its person’s right to file in the linked project' }
)
