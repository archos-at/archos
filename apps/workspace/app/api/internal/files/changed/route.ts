import { internalApiRoute } from '@/lib/api/handler'
import { FILES_CALLBACK_TOKENS } from '@/lib/internal-auth'
import { hearFilesChanges } from '@/lib/files/listener'

export const POST = internalApiRoute('Files Changed', async ({ request }) => hearFilesChanges(await request.text()), {
  tokenEnv: FILES_CALLBACK_TOKENS,
  tenancy: {
    crossTenant:
      'discovery only: finds the organization of each document the file service told about; each ' +
      "organization's rows are written inside withTenant for that organization, so every write is subject " +
      'to row-level security',
  },
})
