import { eventStreamResponse } from '@/lib/api/event-stream'
import { apiRoute } from '@/lib/api/handler'
import { requireCollaborationEnabled } from '@/lib/authz/feature-flags'
import {
  LIVE_REAUTHORIZE_MS,
  requireConversationSpectator,
  stillMayWatchConversation,
} from '@/lib/conversations/live'
import { subscribeConversationFrames } from '@/lib/events/conversation-frames'

type Params = { id: string }

const RETRY_MS = 2_000

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const gated = requireCollaborationEnabled(session)
    if (gated) return gated

    await requireConversationSpectator(session, params.id)

    const conversationId = params.id
    return eventStreamResponse(request, {
      label: 'live',
      retryMs: RETRY_MS,
      subscribe: async ({ write, close }) => {
        const send = (frame: Record<string, unknown>): void => write(`data: ${JSON.stringify(frame)}\n\n`)

        const unsubscribe = await subscribeConversationFrames(conversationId, ({ payload }) => {
          send({ kind: 'frame', payload })
        })
        if (!unsubscribe) {
          send({ kind: 'unsupported' })
          close()
          return null
        }

        const recheck = setInterval(() => {
          void stillMayWatchConversation(session, conversationId).then((allowed) => {
            if (allowed) return
            send({ kind: 'revoked' })
            close()
          })
        }, LIVE_REAUTHORIZE_MS)

        return async () => {
          clearInterval(recheck)
          await unsubscribe()
        }
      },
    })
  },
  { authz: { enforcedBy: 'requireConversationSpectator (requireResourceAccess, viewer)' } }
)
