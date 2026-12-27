import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { FEATURE_FLAGS, requireFeature } from '@/lib/authz/feature-flags'
import { zdrStandingOf } from '@/lib/model-config/zdr-standing'
import { zdrPutSchema } from '@/lib/organizations/organization-wire'
import { setOrgZdrOnly } from '@/lib/organizations/service'

export const PUT = apiRoute(
  async ({ session, request }) => {
    const gated = requireFeature(session, FEATURE_FLAGS.modelConfiguration)
    if (gated) return gated
    const { enabled } = await parseJsonBody(request, zdrPutSchema)
    const { zdrOnly } = await setOrgZdrOnly(session, enabled, request)
    const { zdrApplicable, zdrCoverage } = await zdrStandingOf(session.organizationId, zdrOnly)
    return { zdrOnly, zdrApplicable, zdrCoverage }
  },
  { authz: { permission: ORG_PERMISSIONS.modelsManage } }
)
