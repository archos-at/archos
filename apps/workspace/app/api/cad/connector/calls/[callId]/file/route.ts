import { publicApiRoute } from '@/lib/api/handler'
import { acceptFile, requireDevice } from '@/lib/cad/connector-service'
import { CAD_CONNECTOR_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute<{ callId: string }>(
  async ({ request, params }) => {
    const device = await requireDevice(request)
    await enforceLimit(CAD_CONNECTOR_LIMIT, device.id)
    await acceptFile(device, params.callId, request)
  },
  { why: 'a machine has no session: requireDevice checks its token, and it sends a file only for an export it was asked for' }
)
