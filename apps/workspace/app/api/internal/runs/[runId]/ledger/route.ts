import { internalApiRoute, parseJsonBody } from '@/lib/api/handler'
import { applyRunLedgerOp } from '@/lib/runs/service'
import { runLedgerRequestSchema } from '@/lib/runs/run-ledger-types'

type Params = { runId: string }

export const POST = internalApiRoute<Params>(
  'Run Ledger',
  async ({ request, params }) => {
    const op = await parseJsonBody(request, runLedgerRequestSchema)
    return applyRunLedgerOp(params.runId, op)
  },
  {
    tenancy: {
      fromPayload:
        'the task_runs row named by params.runId — resolved under platform access, then entered as that run’s organization. The body never names one',
    },
  },
)
