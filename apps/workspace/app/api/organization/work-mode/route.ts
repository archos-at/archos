import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { workModeOfficeSchema } from '@/lib/autonomy/wire'
import { saveWorkWithoutAsking, workWithoutAskingOn } from '@/lib/organizations/work-without-asking'

export const GET = apiRoute(async ({ session }) => ({ on: await workWithoutAskingOn(session.organizationId) }), {
  authz: {
    sessionOnly: true,
    why: 'every member may know whether their office lets the agent do safe work without asking; keyed by session.organizationId, and the write requires org:settings:manage below',
  },
})

export const PUT = apiRoute(
  async ({ session, request }) => {
    const { on } = await parseJsonBody(request, workModeOfficeSchema)
    return { on: await saveWorkWithoutAsking(session, on, request) }
  },
  { authz: { permission: ORG_PERMISSIONS.settingsManage } }
)
