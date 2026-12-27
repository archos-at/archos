import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { toDocumentVersionView, transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { submitRequestSchema } from '@/lib/documents/lifecycle-types'
import { resolveNamedReviewers } from '@/lib/documents/reviewers'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { reviewerUserIds, reviewer, orderMessage, dueAt } = await parseJsonBody(
      request,
      submitRequestSchema,
    )
    const version = await transitionDocumentVersion(session, params.id, params.versionId, 'submit', {
      reviewerUserIds: await resolveNamedReviewers(session, params.id, reviewerUserIds, reviewer),
      orderMessage,
      dueAt,
      request,
      ...(actingReaderIsAgent() ? { actingHuman: false } : {}),
    })
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  { authz: { enforcedBy: 'transitionDocumentVersion(submit) -> getAccessibleDocument + requireProjectAccess (project:edit | project:documents:write); a reviewer named by name is matched among the colleagues listReviewCandidates allows' } }
)
