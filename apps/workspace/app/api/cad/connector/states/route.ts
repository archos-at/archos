import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { requireDevice } from '@/lib/cad/connector-service'
import { acceptState } from '@/lib/cad/states/state-service'
import { cadStateSchema } from '@/lib/cad/states/state-wire'
import { fromMachine } from '@/lib/cad/wire'
import { CAD_CONNECTOR_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    const device = await requireDevice(request)
    await enforceLimit(CAD_CONNECTOR_LIMIT, device.id)
    return acceptState(device, await parseJsonBody(request, fromMachine(cadStateSchema)), request)
  },
  { why: 'a machine has no session: requireDevice checks its token, and requireSharing its person’s right to file in the linked project' }
)
