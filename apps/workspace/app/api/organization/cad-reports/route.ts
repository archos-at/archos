import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { cadOfficeReportsSchema } from '@/lib/cad/machine-telemetry'
import { officeReportsStanding, saveOfficeReports } from '@/lib/cad/office-reports'

export const GET = apiRoute(async ({ session }) => officeReportsStanding(session.organizationId), {
  authz: {
    sessionOnly: true,
    why: 'every member may know what the office’s computers report; keyed by session.organizationId, and the write requires org:settings:manage below',
  },
})

export const PUT = apiRoute(
  async ({ session, request }) => {
    await saveOfficeReports(session, await parseJsonBody(request, cadOfficeReportsSchema), request)
    return officeReportsStanding(session.organizationId)
  },
  { authz: { permission: ORG_PERMISSIONS.settingsManage } }
)
