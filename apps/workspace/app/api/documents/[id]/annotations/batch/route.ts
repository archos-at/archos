import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { AGENT_MARK_FIELDS, createManyAsAgent, refuseAgentFields } from '@/lib/annotations/agent-acts'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { createAnnotationBatch } from '@/lib/annotations/service'
import { createAnnotationBatchRequestSchema } from '@/lib/annotations/batch-wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const body = await parseJsonBody(request, createAnnotationBatchRequestSchema)
    if (actingReaderIsAgent()) return createManyAsAgent(session, params.id, body)
    refuseAgentFields(body, AGENT_MARK_FIELDS)
    return createAnnotationBatch(session, params.id, body, { kind: 'person', peerId: roomPeerOf(request) })
  },
  {
    authz: { enforcedBy: 'createAnnotationBatch -> getAccessibleDocument (project:documents:write); the agent through createManyAsAgent' },
    status: 201,
  }
)
