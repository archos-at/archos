import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { replyAsAgent } from '@/lib/annotations/agent-acts'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { replyToAnnotation } from '@/lib/annotations/service'
import { createReplyRequestSchema } from '@/lib/annotations/types'

type Params = { id: string; annotationId: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const body = await parseJsonBody(request, createReplyRequestSchema)
    return actingReaderIsAgent()
      ? replyAsAgent(session, params.id, params.annotationId, body)
      : replyToAnnotation(session, params.id, params.annotationId, body, { kind: 'person', peerId: roomPeerOf(request) })
  },
  {
    authz: { enforcedBy: 'replyToAnnotation -> getAccessibleDocument (project:documents:write)' },
    status: 201,
  }
)
