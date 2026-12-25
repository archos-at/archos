import { apiRoute } from '@/lib/api/handler'
import { confirmTopicAgreement } from '@/lib/project-topics/agreements'

export const POST = apiRoute<{ id: string; topicId: string; agreementId: string }>(
  async ({ session, params, request }) => confirmTopicAgreement(session, params.id, params.topicId, params.agreementId, request),
  { authz: { enforcedBy: 'confirmTopicAgreement (requireProjectAccess project:documents:write | project:edit)' } }
)
