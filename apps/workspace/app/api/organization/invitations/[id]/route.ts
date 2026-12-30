import { apiRoute } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { withdrawInvitation } from '@/lib/organizations/invitations'

export const DELETE = apiRoute<{ id: string }>(
  async ({ session, params, request }) => withdrawInvitation(session, params.id, request),
  { authz: { permission: ORG_PERMISSIONS.membersManage } }
)
