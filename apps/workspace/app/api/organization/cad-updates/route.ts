import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { officeUpdatesStanding, saveOfficeUpdates } from '@/lib/cad/office-updates'
import { cadOfficeUpdatesSchema } from '@/lib/cad/update-wire'

export const GET = apiRoute(async ({ session }) => officeUpdatesStanding(session.organizationId), {
  authz: {
    sessionOnly: true,
    why: 'every member may know when the office’s computers take a new version of the CAD connector; keyed by session.organizationId, and the write requires org:settings:manage below',
  },
})

export const PUT = apiRoute(
  async ({ session, request }) => {
    await saveOfficeUpdates(session, await parseJsonBody(request, cadOfficeUpdatesSchema), request)
    return officeUpdatesStanding(session.organizationId)
  },
  { authz: { permission: ORG_PERMISSIONS.settingsManage } }
)
