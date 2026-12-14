import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { answerAnnotationDraft, setAnswerAsAnnotation } from '@/lib/annotations/answer-annotation'
import { answerAnnotationQuerySchema, answerAnnotationRequestSchema } from '@/lib/annotations/answer-annotation-wire'

type Params = { id: string; messageId: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { documentId } = parseQuery(request, answerAnnotationQuerySchema)
    return { draft: await answerAnnotationDraft(session, params.id, params.messageId, documentId) }
  },
  {
    authz: {
      enforcedBy: 'answerAnnotationDraft (requireResourceAccess viewer on the conversation, getAccessibleDocument read)',
    },
  }
)

export const POST = apiRoute<Params>(
  async ({ session, params, request }) =>
    setAnswerAsAnnotation(session, params.id, params.messageId, await parseJsonBody(request, answerAnnotationRequestSchema), {
      kind: 'person',
      peerId: roomPeerOf(request),
    }),
  {
    authz: {
      enforcedBy:
        'setAnswerAsAnnotation (requireResourceAccess viewer on the conversation) -> createAnnotation -> getAccessibleDocument (project:documents:write)',
    },
    status: 201,
  }
)
