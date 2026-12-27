import { readBoundedBody, declaredContentLength } from '@/lib/api/bounded-body'
import { BadRequestError } from '@/lib/api/errors'
import { publicApiRoute } from '@/lib/api/handler'
import { acceptResult, requireDevice } from '@/lib/cad/connector-service'
import { CAD_LIMITS, cadResultSchema, fromMachine } from '@/lib/cad/wire'
import { CAD_CONNECTOR_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'

const ENVELOPE_BYTES = 10_000

async function resultFrom(request: Request) {
  const expectedLength = declaredContentLength(request)
  const bytes = await readBoundedBody(request, { expectedLength, maxBytes: CAD_LIMITS.resultBytes + ENVELOPE_BYTES })
  try {
    return fromMachine(cadResultSchema).parse(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    throw new BadRequestError('The result is not one this workspace reads.')
  }
}

export const POST = publicApiRoute<{ callId: string }>(
  async ({ request, params }) => {
    const device = await requireDevice(request)
    await enforceLimit(CAD_CONNECTOR_LIMIT, device.id)
    await acceptResult(device, params.callId, await resultFrom(request))
  },
  { why: 'a machine has no session: requireDevice checks its token, and it answers only a call it was given' }
)
