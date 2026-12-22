import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { inviteSchema } from '@/lib/organizations/invitation-wire'
import { inviteToOrganization, listInvitations } from '@/lib/organizations/invitations'

export const GET = apiRoute(async ({ session }) => listInvitations(session), {
  authz: { permission: ORG_PERMISSIONS.membersManage },
})

export const POST = apiRoute(
  async ({ session, request }) => {
    const input = await parseJsonBody(request, inviteSchema)
    return { invitation: await inviteToOrganization(session, input, request) }
  },
  { status: 201, authz: { permission: ORG_PERMISSIONS.membersManage } }
)
