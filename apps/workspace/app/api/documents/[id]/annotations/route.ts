import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { AGENT_MARK_FIELDS, createAsAgent, refuseAgentFields } from '@/lib/annotations/agent-acts'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { createAnnotation, listAnnotations } from '@/lib/annotations/service'
import { createAnnotationRequestSchema } from '@/lib/annotations/types'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => listAnnotations(session, params.id), {
  authz: { enforcedBy: 'listAnnotations -> getAccessibleDocument (read)' },
})

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const body = await parseJsonBody(request, createAnnotationRequestSchema)
    if (actingReaderIsAgent()) return createAsAgent(session, params.id, body)
    refuseAgentFields(body, AGENT_MARK_FIELDS)
    return createAnnotation(session, params.id, body, { kind: 'person', peerId: roomPeerOf(request) })
  },
  {
    authz: { enforcedBy: 'createAnnotation -> getAccessibleDocument (project:documents:write); the agent through createAsAgent' },
    status: 201,
  }
)
