import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { modelSharingOn, saveModelSharing } from '@/lib/organizations/model-sharing'
import { modelSharingSchema } from '@/lib/organizations/organization-wire'

export const GET = apiRoute(async ({ session }) => ({ on: await modelSharingOn(session.organizationId) }), {
  authz: {
    sessionOnly: true,
    why: "every member may know whether their office shares open models; keyed by session.organizationId, and the write requires org:settings:manage below",
  },
})

export const PUT = apiRoute(
  async ({ session, request }) => {
    const { on } = await parseJsonBody(request, modelSharingSchema)
    return { on: await saveModelSharing(session, on, request) }
  },
  { authz: { permission: ORG_PERMISSIONS.settingsManage } }
)
