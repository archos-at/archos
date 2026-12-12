import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { revisionQuestionAnswerSchema } from '@/lib/documents/document-wire'
import { answerRevisionQuestion, revisionQuestionOf } from '@/lib/documents/revision-question'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => ({ question: await revisionQuestionOf(session, params.id) }),
  {
    authz: {
      enforcedBy:
        'revisionQuestionOf -> getAccessibleDocument (read); asks only a person canWriteDocument allows on both Fassungen',
    },
  }
)

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const input = await parseJsonBody(request, revisionQuestionAnswerSchema)
    return answerRevisionQuestion(session, params.id, input, request)
  },
  {
    authz: {
      enforcedBy:
        'answerRevisionQuestion -> getAccessibleDocument (write), then setRevisionLink -> getAccessibleDocument x2 (write) per sheet',
    },
  }
)
