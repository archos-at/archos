import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { requireDevice, sync } from '@/lib/cad/connector-service'
import { cadSyncSchema, fromMachine } from '@/lib/cad/wire'
import { CAD_CONNECTOR_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    const device = await requireDevice(request)
    await enforceLimit(CAD_CONNECTOR_LIMIT, device.id)
    return sync(device, await parseJsonBody(request, fromMachine(cadSyncSchema)), request.signal)
  },
  { why: 'a machine has no session: requireDevice checks its token, and it reports for and works for its own person only' }
)
