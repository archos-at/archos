import { actingTurn } from '@/lib/agent-api/acting-session'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { PRODUCT_NAME } from '@/lib/brand'
import { findConversationInOrg } from '@/lib/conversations/repository'
import { createProposal, listOpenProposals } from '@/lib/proposals/service'
import {
  createProposalRequestSchema,
  proposalListQuerySchema,
  type CreateProposalResponse,
  type ProposalListResponse,
} from '@/lib/proposals/types'

export const GET = apiRoute(
  async ({ session, request }): Promise<ProposalListResponse> =>
    listOpenProposals(session, parseQuery(request, proposalListQuerySchema)),
  {
    authz: {
      enforcedBy:
        'listOpenProposals (requireProjectAccess project:view on a project shelf; per row: viewer on its conversation, or every document it names resolvable for the reader)',
    },
  }
)

export const POST = apiRoute(
  async ({ session, request }): Promise<CreateProposalResponse> => {
    const body = await parseJsonBody(request, createProposalRequestSchema)
    const turn = actingTurn()
    if (!turn) {
      throw new UnprocessableError(`A proposal is made by ${PRODUCT_NAME} in a turn of a conversation.`, { reason: 'no-turn' })
    }
    const conversation = await findConversationInOrg(turn.conversationId, session.organizationId)
    if (!conversation) throw new NotFoundError('Conversation not found')
    if (!conversation.projectId) {
      throw new UnprocessableError('This conversation is not in a project. Workspace changes are proposed in one.', {
        reason: 'no-project',
      })
    }
    const row = await createProposal(session, {
      projectId: conversation.projectId,
      kind: body.kind,
      payload: body.payload,
      conversationId: turn.conversationId,
      answerMessageId: turn.answerMessageId,
      originCardIndex: body.originCardIndex ?? null,
    })
    return { id: row.id, status: row.status }
  },
  {
    authz: {
      enforcedBy:
        'createProposal (requireProjectAccess project:view); only in the acting turn of an agent, on its conversation’s project',
    },
    status: 201,
  }
)
