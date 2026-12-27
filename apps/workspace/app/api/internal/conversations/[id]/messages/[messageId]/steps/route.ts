import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { internalApiRoute, parseJsonBody } from '@/lib/api/handler'
import { withSystemReader } from '@/lib/db/tenant-context'
import { internalTurnStepsSchema, recordTurnSteps } from '@/lib/turns/turn-steps'

type Params = { id: string; messageId: string }

const messageIdSchema = z.guid()

export const PUT = internalApiRoute<Params>(
  'Internal Turn Steps',
  async ({ request, params }) => {
    const messageId = messageIdSchema.safeParse(params.messageId)
    if (!messageId.success) throw new BadRequestError('Invalid message id')
    const { organizationId, frames, interrupted } = await parseJsonBody(request, internalTurnStepsSchema)
    return withSystemReader(organizationId, 'agent-host', () => recordTurnSteps(organizationId, params.id, messageId.data, frames, interrupted))
  },
  { tenancy: { fromPayload: 'body.organizationId' } }
)
