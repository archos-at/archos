import { NextResponse } from 'next/server'
import { z } from 'zod'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { FILES_CALLBACK_TOKENS } from '@/lib/internal-auth'
import { withTenant } from '@/lib/db/tenant-context'
import { resolveOfficeKey } from '@/lib/llm-credentials/office-key'
import { resolveActiveCredentialForBackend } from '@/lib/llm-credentials/service'

const querySchema = z.object({
  organizationId: z.string().regex(/^org_[A-Za-z0-9]+$/, 'not a WorkOS organization id'),
})

export const GET = internalApiRoute(
  'llm-credential',
  async ({ request }) => {
    const { organizationId } = parseQuery(request, querySchema)
    const [credential, platformKey] = await withTenant({ organizationId }, () =>
      Promise.all([resolveActiveCredentialForBackend(organizationId), resolveOfficeKey(organizationId)])
    )
    return NextResponse.json(
      { credential, platformKey },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  },
  { tokenEnv: FILES_CALLBACK_TOKENS, tenancy: { fromPayload: '?organizationId' } }
)
