import { NextResponse } from 'next/server'
import { z } from 'zod'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { FILES_CALLBACK_TOKENS } from '@/lib/internal-auth'
import { withTenant } from '@/lib/db/tenant-context'
import { resolveOfficeKey, type ServedOfficeKey } from '@/lib/llm-credentials/office-key'
import { resolveActiveCredentialForBackend } from '@/lib/llm-credentials/service'

const querySchema = z.object({
  organizationId: z.string().regex(/^org_[A-Za-z0-9]+$/, 'not a WorkOS organization id'),
})

const OWN_KEY_WAITS_MS = 2_000

interface Held {
  platformKey: ServedOfficeKey | null
  platformKeyUnavailable: boolean
  refused?: unknown
}

const heldFor = (organizationId: string): Promise<Held> =>
  resolveOfficeKey(organizationId).then(
    (platformKey) => ({ platformKey, platformKeyUnavailable: false }),
    (refused: unknown) => ({ platformKey: null, platformKeyUnavailable: true, refused })
  )

const tooLate = (): Promise<Held> =>
  new Promise((resolve) => setTimeout(resolve, OWN_KEY_WAITS_MS, { platformKey: null, platformKeyUnavailable: true }))

export const GET = internalApiRoute(
  'llm-credential',
  async ({ request }) => {
    const { organizationId } = parseQuery(request, querySchema)
    const { credential, ...held } = await withTenant({ organizationId }, async () => {
      const ours: Promise<Held> = heldFor(organizationId)
      const credential = await resolveActiveCredentialForBackend(organizationId)
      return { credential, ...(await (credential ? Promise.race([ours, tooLate()]) : ours)) }
    })
    if (!credential && 'refused' in held) throw held.refused
    const { platformKey, platformKeyUnavailable } = held
    return NextResponse.json(
      { credential, platformKey, platformKeyUnavailable },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  },
  { tokenEnv: FILES_CALLBACK_TOKENS, tenancy: { fromPayload: '?organizationId' } }
)
