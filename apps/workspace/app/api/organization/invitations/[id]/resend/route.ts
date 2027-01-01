import { apiRoute } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { resendInvitation } from '@/lib/organizations/invitations'

export const POST = apiRoute<{ id: string }>(
  async ({ session, params, request }) => resendInvitation(session, params.id, request),
  { authz: { permission: ORG_PERMISSIONS.membersManage } }
)
