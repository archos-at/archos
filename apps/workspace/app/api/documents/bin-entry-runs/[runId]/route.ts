import { apiRoute } from '@/lib/api/handler'
import { NotFoundError } from '@/lib/api/errors'
import { getBinEntryRun } from '@/lib/projects/bin-entry-runs/service'
import { binEntryRunParamsSchema } from '@/lib/projects/bin-entry-runs/types'

type Params = { runId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const parsed = binEntryRunParamsSchema.safeParse(params)
    if (!parsed.success) throw new NotFoundError('Run not found')
    return getBinEntryRun(session, parsed.data.runId)
  },
  { authz: { enforcedBy: 'getBinEntryRun (the requester only; ids and refusal codes, no content)' } }
)
