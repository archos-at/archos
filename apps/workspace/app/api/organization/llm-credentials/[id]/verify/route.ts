import { apiRoute } from '@/lib/api/handler'
import { BadRequestError } from '@/lib/api/errors'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { FEATURE_FLAGS, requireFeature } from '@/lib/authz/feature-flags'
import { verifyOrgCredential } from '@/lib/llm-credentials/service'
import { isUuid } from '@/lib/ids'

export const POST = apiRoute<{ id: string }>(
  async ({ session, request, params }) => {
    const gated = requireFeature(session, FEATURE_FLAGS.byokLlm)
    if (gated) return gated
    if (!isUuid(params.id)) throw new BadRequestError('Invalid credential id')
    return verifyOrgCredential(session, params.id, request)
  },
  { authz: { permission: ORG_PERMISSIONS.modelsManage } }
)
