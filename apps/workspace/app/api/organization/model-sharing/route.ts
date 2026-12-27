import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { saveModelSharing } from '@/lib/organizations/model-sharing'
import { modelSharingStanding } from '@/lib/organizations/model-sharing-standing'
import { modelSharingSchema } from '@/lib/organizations/organization-wire'

export const GET = apiRoute(async ({ session }) => modelSharingStanding(session.organizationId), {
  authz: {
    sessionOnly: true,
    why: "every member may know whether their office shares open models and who set it; keyed by session.organizationId, and the write requires org:settings:manage below",
  },
})

export const PUT = apiRoute(
  async ({ session, request }) => {
    const { on } = await parseJsonBody(request, modelSharingSchema)
    await saveModelSharing(session, on, request)
    return modelSharingStanding(session.organizationId)
  },
  { authz: { permission: ORG_PERMISSIONS.settingsManage } }
)
