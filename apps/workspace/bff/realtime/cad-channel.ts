import 'server-only'
import { ForbiddenError } from '@/lib/api/errors'
import { cadEventSchema, cadTopic, parseCadChannelId } from '@/lib/cad/live-events'
import { defineChannel } from './channel'

export const cadChannel = defineChannel({
  kind: 'cad',
  parse: parseCadChannelId,
  topics: ({ userId }, organizationId) => [cadTopic(organizationId, userId)],
  authorize: async (session, { userId }) => {
    if (userId !== session.userId) throw new ForbiddenError()
  },
  reauthorizeMs: 30_000,
  events: cadEventSchema,
})
