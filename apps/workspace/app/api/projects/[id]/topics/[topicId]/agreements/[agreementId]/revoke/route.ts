import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { revokeTopicAgreement } from '@/lib/project-topics/agreements'
import { topicAgreementRevokeSchema } from '@/lib/project-topics/project-topics-wire'

export const POST = apiRoute<{ id: string; topicId: string; agreementId: string }>(
  async ({ session, params, request }) =>
    revokeTopicAgreement(session, params.id, params.topicId, params.agreementId, await parseJsonBody(request, topicAgreementRevokeSchema), request),
  { authz: { enforcedBy: 'revokeTopicAgreement (requireProjectAccess project:documents:write | project:edit; an agreed state needs project:manage)' } }
)
