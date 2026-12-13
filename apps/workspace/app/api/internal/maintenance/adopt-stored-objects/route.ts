import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { adoptStoredObjects, probeStoredObjects, storedObjectsLeft, storeNamed } from '@/lib/files/adopt-stored'

const TENANCY = {
  crossTenant:
    'every organization whose rows still name bytes by an old key; the move steps up itself (withPlatformAccess) ' +
    'to find those rows and asks the file service as each row’s own organization',
}

const probeSchema = z.object({ store: z.string().min(1).optional(), after: z.guid().optional() })

export const GET = internalApiRoute(
  'AdoptStoredObjects',
  async ({ request }) => {
    const { store, after } = parseQuery(request, probeSchema)
    if (!store) return { stores: await storedObjectsLeft() }
    const probed = storeNamed(store)
    if (!probed) throw new BadRequestError(`No store is named ${store}`)
    return { probe: await probeStoredObjects(probed, after ?? null) }
  },
  { tenancy: TENANCY },
)

export const POST = internalApiRoute('AdoptStoredObjects', async () => ({ stores: await adoptStoredObjects() }), { tenancy: TENANCY })
