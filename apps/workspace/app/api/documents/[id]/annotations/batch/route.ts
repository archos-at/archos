import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { createAnnotationBatch } from '@/lib/annotations/service'
import { createAnnotationBatchRequestSchema } from '@/lib/annotations/batch-wire'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    createAnnotationBatch(session, params.id, await parseJsonBody(request, createAnnotationBatchRequestSchema), {
      kind: 'person',
      peerId: roomPeerOf(request),
    }),
  {
    authz: { enforcedBy: 'createAnnotationBatch -> getAccessibleDocument (project:documents:write)' },
    status: 201,
  }
)
