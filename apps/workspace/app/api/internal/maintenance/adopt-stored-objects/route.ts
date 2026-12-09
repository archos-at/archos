import { internalApiRoute } from '@/lib/api/handler'
import { adoptStoredObjects, storedObjectsLeft } from '@/lib/files/adopt-stored'

const TENANCY = {
  crossTenant:
    'every organization whose rows still name bytes by an old key; the move steps up itself (withPlatformAccess) ' +
    'to find those rows and asks the file service as each row’s own organization',
}

export const GET = internalApiRoute('AdoptStoredObjects', async () => ({ stores: await storedObjectsLeft() }), { tenancy: TENANCY })

export const POST = internalApiRoute('AdoptStoredObjects', async () => ({ stores: await adoptStoredObjects() }), { tenancy: TENANCY })
