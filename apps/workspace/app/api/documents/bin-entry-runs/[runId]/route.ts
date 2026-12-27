import { apiRoute } from '@/lib/api/handler'
import { getBinEntryRun } from '@/lib/projects/bin-entry-runs/service'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => getBinEntryRun(session, params.runId),
  { authz: { enforcedBy: 'getBinEntryRun (the requester only; ids and refusal codes, no content)' } }
)
