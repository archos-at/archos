import { apiRoute, parseQuery } from '@/lib/api/handler'
import { FEATURE_FLAGS, isProjectSetupWindowEnabled, requireFeature } from '@/lib/authz/feature-flags'
import { searchSites } from '@/lib/site-resolution/search'
import { siteSearchQuerySchema } from '@/lib/site-resolution/wire'

export const GET = apiRoute(
  async ({ session, request }) => {
    const gated = requireFeature(session, FEATURE_FLAGS.siteResolution)
    if (gated) return gated
    const { q } = parseQuery(request, siteSearchQuerySchema)
    return searchSites(session, q, new Date(), { widely: isProjectSetupWindowEnabled(session), signal: request.signal })
  },
  {
    authz: {
      sessionOnly: true,
      why: 'a public register hosted in the cell, read by prefix for the text typed so far; plus the setup rulesets the organization already reads under row-level security',
    },
  },
)
