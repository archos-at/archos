import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { memberConnectorsSchema } from '@/lib/connectors/wire'
import { memberConnectorsAllowed, saveMemberConnectorsAllowed } from '@/lib/organizations/member-connectors'

export const GET = apiRoute(async ({ session }) => ({ allowed: await memberConnectorsAllowed(session.organizationId) }), {
  authz: {
    sessionOnly: true,
    why: "every member reads their own organization's choice (it says whether they may add a connector); keyed by session.organizationId, and the write requires org:settings:manage below",
  },
})

export const PUT = apiRoute(
  async ({ session, request }) => {
    const { allowed } = await parseJsonBody(request, memberConnectorsSchema)
    return { allowed: await saveMemberConnectorsAllowed(session, allowed, request) }
  },
  { authz: { permission: ORG_PERMISSIONS.settingsManage } },
)
