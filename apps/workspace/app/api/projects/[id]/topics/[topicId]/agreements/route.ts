import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { markTopicAgreement } from '@/lib/project-topics/agreements'
import { topicAgreementCreateSchema } from '@/lib/project-topics/project-topics-wire'

export const POST = apiRoute<{ id: string; topicId: string }>(
  async ({ session, params, request }) =>
    markTopicAgreement(session, params.id, params.topicId, await parseJsonBody(request, topicAgreementCreateSchema), request),
  { status: 201, authz: { enforcedBy: 'markTopicAgreement (requireProjectAccess project:documents:write | project:edit; the mail must be under the topic and visible)' } }
)
