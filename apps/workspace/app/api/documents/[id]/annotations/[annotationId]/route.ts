import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { AGENT_UPDATE_FIELDS, deleteAsAgent, refuseAgentFields, updateAsAgent } from '@/lib/annotations/agent-acts'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { deleteAnnotation, readAnnotation, updateAnnotation } from '@/lib/annotations/service'
import { updateAnnotationRequestSchema } from '@/lib/annotations/types'

type Params = { id: string; annotationId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => ({ annotation: await readAnnotation(session, params.id, params.annotationId) }),
  { authz: { enforcedBy: 'readAnnotation -> getAccessibleDocument (read)' } }
)

export const PATCH = apiRoute<Params>(
  async ({ session, request, params }) => {
    const body = await parseJsonBody(request, updateAnnotationRequestSchema)
    if (actingReaderIsAgent()) return updateAsAgent(session, params.id, params.annotationId, body)
    refuseAgentFields(body, AGENT_UPDATE_FIELDS)
    return updateAnnotation(session, params.id, params.annotationId, body, { kind: 'person', peerId: roomPeerOf(request) })
  },
  { authz: { enforcedBy: 'updateAnnotation -> getAccessibleDocument (project:documents:write); the agent through updateAsAgent' } }
)

export const DELETE = apiRoute<Params>(
  async ({ session, request, params }) =>
    actingReaderIsAgent()
      ? deleteAsAgent(session, params.id, params.annotationId)
      : deleteAnnotation(session, params.id, params.annotationId, { kind: 'person', peerId: roomPeerOf(request) }),
  { authz: { enforcedBy: 'deleteAnnotation -> getAccessibleDocument (project:documents:write), own marks only' } }
)
