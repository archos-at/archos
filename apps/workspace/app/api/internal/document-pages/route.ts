import { internalApiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import { readDocumentSheets, storePageMap } from '@/lib/sheets/service'
import { documentSheetsQuerySchema, storePageMapRequestSchema } from '@/lib/sheets/sheet-wire'

export const POST = internalApiRoute(
  'document-pages',
  async ({ request }) => storePageMap(await parseJsonBody(request, storePageMapRequestSchema)),
  { tenancy: { fromPayload: 'body.organizationId, the org the ingest was dispatched for' } }
)

export const GET = internalApiRoute(
  'document-pages',
  async ({ request }) => readDocumentSheets(parseQuery(request, documentSheetsQuerySchema)),
  { tenancy: { fromPayload: '?organizationId, the org whose Fassung link asked for the sheets' } }
)
