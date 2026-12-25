/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runs/service', () => ({ applyRunLedgerOp: vi.fn() }))

import { NotFoundError } from '@/lib/api/errors'
import { applyRunLedgerOp } from '@/lib/runs/service'
import { emptyRunLedger } from '@/lib/runs/run-ledger'
import { POST } from './route'

const SECRET = 'internal-token-for-tests' // pragma: allowlist secret
const RUN = '6f1a0f7e-2b1f-4a4e-9a4e-2f0f1a6d9c31'
const T0 = new Date('2026-09-16T08:00:00.000Z')

const LEDGER = emptyRunLedger(RUN, T0)

function call(body: unknown, headers: Record<string, string> = { 'x-internal-token': SECRET }) {
  return POST(
    new Request(`https://example.test/api/internal/runs/${RUN}/ledger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ runId: RUN }) },
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(applyRunLedgerOp).mockResolvedValue({ runId: RUN, ledger: LEDGER })
})

describe('POST /api/internal/runs/[runId]/ledger', () => {
  it('appends what the body says, under the run id from the PATH', async () => {
    const step = {
      id: 'batch-1',
      phase: 'researching' as const,
      intent: 'OIB-2 auf Fluchtwegbreiten prüfen',
      startedAt: T0.toISOString(),
      docs: [],
    }

    const response = await call({ op: 'append', steps: [step], status: 'running' })
    expect(await response.json()).toEqual(JSON.parse(JSON.stringify({ runId: RUN, ledger: LEDGER })))
    expect(applyRunLedgerOp).toHaveBeenCalledWith(RUN, {
      op: 'append',
      steps: [step],
      status: 'running',
    })
  })

  it('refuses a body that names its own run', async () => {
    const response = await call({ op: 'append', runId: 'some-other-run' })
    expect(response.status).toBe(400)
    expect(applyRunLedgerOp).not.toHaveBeenCalled()
  })

  it('hands a refusal to the caller with a status and a code it can act on', async () => {
    vi.mocked(applyRunLedgerOp).mockRejectedValue(new NotFoundError('Unknown run'))

    const response = await call({ op: 'append' })
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' })
  })
})
