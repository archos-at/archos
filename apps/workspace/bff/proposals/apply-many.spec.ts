// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { applyProposals } from './apply-many'
import { applyManyRequestSchema } from './apply-many-wire'

const applyProposal = vi.fn()

vi.mock('./service', () => ({ applyProposal: (...args: unknown[]) => applyProposal(...args) }))

const session = { userId: 'user_anna' } as unknown as AuthorizedSession
const request = new Request('http://localhost/api/proposals/apply-many', { method: 'POST' })
const A = '00000000-0000-4000-8000-0000000000c1'
const B = '00000000-0000-4000-8000-0000000000c2'

beforeEach(() => {
  applyProposal.mockReset()
})

describe('applying several proposals in one request', () => {
  it('applies each in order, once, and a refused one does not stop the rest', async () => {
    applyProposal.mockImplementation(async (_session: unknown, id: string) => {
      if (id === A) throw new ApiError(409, 'PROPOSAL_NOT_OPEN', 'This proposal was already decided.')
      return { id, status: 'applied' }
    })

    const { results } = await applyProposals(session, { proposalIds: [A, B, A] }, request, 'de')

    expect(applyProposal.mock.calls.map(([, id]) => id)).toEqual([A, B])
    expect(applyProposal.mock.calls[0][3]).toEqual({ locale: 'de' })
    expect(results).toEqual([
      { id: A, error: 'This proposal was already decided.', code: 'PROPOSAL_NOT_OPEN' },
      { id: B, proposal: { id: B, status: 'applied' } },
    ])
  })

  it('answers an unexpected failure for its own id and goes on with the rest', async () => {
    applyProposal.mockImplementation(async (_session: unknown, id: string) => {
      if (id === A) throw new Error('settle failed')
      return { id, status: 'applied' }
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const { results } = await applyProposals(session, { proposalIds: [A, B] }, request, 'de')

    expect(results).toEqual([
      { id: A, error: 'The outcome is not known; read the proposal again.', code: 'OUTCOME_UNKNOWN' },
      { id: B, proposal: { id: B, status: 'applied' } },
    ])
  })

  it('refuses more than 50 proposals, or none', () => {
    const ids = Array.from({ length: 51 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
    expect(applyManyRequestSchema.safeParse({ proposalIds: ids }).success).toBe(false)
    expect(applyManyRequestSchema.safeParse({ proposalIds: [] }).success).toBe(false)
    expect(applyManyRequestSchema.safeParse({ proposalIds: ids.slice(0, 50) }).success).toBe(true)
  })
})
