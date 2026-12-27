import { z } from 'zod'
import { internalApiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { READ_AGAIN_AT_ONCE, readDocumentsAgain } from '@/lib/files/read-again'

const TENANCY = {
  crossTenant:
    'the platform operator names documents of any organization to read again; the module steps up itself (withPlatformAccess) ' +
    'to find each one’s organization and declares them as that organization',
}

const bodySchema = z.object({ documents: z.array(z.guid()).min(1).max(READ_AGAIN_AT_ONCE) })
const querySchema = z.object({ check: z.literal('1').optional() })

export const POST = internalApiRoute(
  'ReadAgain',
  async ({ request }) => {
    const { check } = parseQuery(request, querySchema)
    const { documents } = await parseJsonBody(request, bodySchema)
    const apply = check === undefined
    return { applied: apply, documents: await readDocumentsAgain(documents, { apply }) }
  },
  { tenancy: TENANCY },
)
