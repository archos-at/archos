import { internalApiRoute, parseQuery } from '@/lib/api/handler'
import { readDocumentSheets } from '@/lib/sheets/service'
import { documentSheetsQuerySchema } from '@/lib/sheets/sheet-wire'

export const GET = internalApiRoute(
  'document-pages',
  async ({ request }) => readDocumentSheets(parseQuery(request, documentSheetsQuerySchema)),
  { tenancy: { fromPayload: '?organizationId, the org whose Fassung link asked for the sheets' } }
)
