import { internalApiRoute, parseJsonBody } from '@/lib/api/handler'
import { storePageMap } from '@/lib/sheets/service'
import { storePageMapRequestSchema } from '@/lib/sheets/sheet-wire'

export const POST = internalApiRoute(
  'document-pages',
  async ({ request }) => storePageMap(await parseJsonBody(request, storePageMapRequestSchema)),
  { tenancy: { fromPayload: 'body.organizationId, the org the ingest was dispatched for' } }
)
