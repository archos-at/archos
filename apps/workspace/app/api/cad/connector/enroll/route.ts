import { clientOf } from '@/lib/api/client-address'
import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { enroll, removeDevice, requireDevice } from '@/lib/cad/connector-service'
import { cadEnrollSchema, fromMachine } from '@/lib/cad/wire'
import { CAD_ENROLL_CLIENT_LIMIT, CAD_ENROLL_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

export const POST = publicApiRoute(
  async ({ request }) => {
    await enforceLimit(CAD_ENROLL_CLIENT_LIMIT, clientOf(request))
    await enforceLimit(CAD_ENROLL_LIMIT, 'deployment')
    return enroll(await parseJsonBody(request, fromMachine(cadEnrollSchema)))
  },
  { why: 'a machine has no session: the single-use code a signed-in person made ten minutes ago at most is its credential' }
)

export const DELETE = publicApiRoute(
  async ({ request }) => {
    const device = await requireDevice(request)
    await removeDevice({ organizationId: device.organizationId, userId: device.userId }, device.id)
  },
  { why: 'a machine has no session: requireDevice checks its token, and it can only remove itself' }
)
