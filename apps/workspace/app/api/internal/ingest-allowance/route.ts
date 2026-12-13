import { NextResponse } from 'next/server'
import { z } from 'zod'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { FILES_CALLBACK_TOKENS } from '@/lib/internal-auth'
import { getIngestAllowance } from '@/lib/budgets/ingest-allowance'
import { withTenant } from '@/lib/db/tenant-context'

const querySchema = z.object({
  organizationId: z.string().regex(/^org_[A-Za-z0-9]+$/, 'not a WorkOS organization id'),
})

export const GET = internalApiRoute(
  'ingest-allowance',
  async ({ request }) => {
    const { organizationId } = parseQuery(request, querySchema)
    const { spent } = await withTenant({ organizationId }, () => getIngestAllowance(organizationId))
    return NextResponse.json({ spent }, { headers: { 'Cache-Control': 'no-store' } })
  },
  { tokenEnv: FILES_CALLBACK_TOKENS, tenancy: { fromPayload: '?organizationId' } }
)
