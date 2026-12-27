import { eventStreamResponse } from '@/lib/api/event-stream'
import { apiRoute } from '@/lib/api/handler'
import { requireCollaborationEnabled } from '@/lib/authz/feature-flags'
import { subscribeUser } from '@/lib/events/bus'

const RETRY_MS = 5_000

export const GET = apiRoute(
  async ({ session, request }) => {
    const gated = requireCollaborationEnabled(session)
    if (gated) return gated

    return eventStreamResponse(request, {
      label: 'stream',
      retryMs: RETRY_MS,
      subscribe: ({ write }) =>
        subscribeUser(session.userId, (envelope) => write(`data: ${JSON.stringify(envelope)}\n\n`)),
    })
  },
  { authz: { enforcedBy: 'per-user SSE channel keyed to session.userId' } }
)
