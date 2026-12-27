import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ServiceUnavailableError } from '@/lib/api/errors'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { mintFilesToken } from '../../../../../workers/files-caller-token'

const querySchema = z.object({
  organizationId: z.string().regex(/^[A-Za-z0-9_.:-]{1,200}$/, 'not an organization the file service names'),
  actor: z.enum(['agent', 'maintenance']).default('agent'),
  until: z.coerce.number().int().positive().refine((until) => until > Date.now() / 1000, 'the run has ended').optional(),
})

export const GET = internalApiRoute(
  'Files Grant',
  async ({ request }) => {
    const { organizationId, actor, until } = parseQuery(request, querySchema)
    const minted = await mintFilesToken({ organizationId, actor, until })
    if (!minted) throw new ServiceUnavailableError('FILES_SIGNING_KEY is not configured')
    return NextResponse.json(minted, { headers: { 'Cache-Control': 'no-store' } })
  },
  { tokenEnv: 'FILES_GRANT_TOKEN', tenancy: { fromPayload: 'signs a file service token for the organization the caller names; reads no tenant data' } }
)
