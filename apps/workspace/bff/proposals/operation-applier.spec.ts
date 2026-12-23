/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/agent-api/dispatch', async () => {
  const actual = await vi.importActual<typeof import('@/lib/agent-api/dispatch')>('@/lib/agent-api/dispatch')
  return { ...actual, callOperation: vi.fn() }
})

import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findOperation } from '@/lib/agent-api/catalog'
import { callOperation } from '@/lib/agent-api/dispatch'
import { findVisibleOperation, visibleOperations } from '@/lib/agent-api/policy'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { applyOperation, PROPOSAL_DECISION_OPERATIONS, PROPOSAL_DECISION_REFUSAL, requireProposableOperation } from './operation-applier'
import type { OperationPayload } from './types'

const SESSION = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const DECISIONS = ['proposal-apply', 'proposal-dismiss', 'agent-change-undo', 'proposal-take-back']

const payload = (operation: string): OperationPayload => ({
  operation,
  input: { params: { id: '6f1c2b8e-3d4a-4b6c-8d7e-9f0a1b2c3d4e' } },
  summary: 'Apply a proposed change',
})

beforeEach(() => vi.clearAllMocks())

describe('proposal decisions', () => {
  it('names real operations', () => {
    expect([...PROPOSAL_DECISION_OPERATIONS].sort()).toEqual([...DECISIONS].sort())
    for (const name of DECISIONS) expect(findOperation(name), `${name} left the catalog`).toBeDefined()
  })

  it.each(DECISIONS)('%s is absent from the agent’s catalog and offered to an external agent', (name) => {
    const officeAgent: AgentPrincipal = { actor: 'piloti', credential: 'turn', session: SESSION, clientId: null, scopes: [] }
    const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session: SESSION, clientId: 'claude', scopes: [] }
    expect(visibleOperations(officeAgent).map((op) => op.name)).not.toContain(name)
    expect(findVisibleOperation(officeAgent, name)).toBeUndefined()
    expect(findVisibleOperation(agent, name)?.name).toBe(name)
  })

  it.each(DECISIONS)('refuses to file %s as a proposal', (name) => {
    expect(() => requireProposableOperation(payload(name))).toThrow(UnprocessableError)
    expect(() => requireProposableOperation(payload(name))).toThrow(PROPOSAL_DECISION_REFUSAL)
  })

  it.each(DECISIONS)('applies no %s filed before the refusal: nothing is called', async (name) => {
    const results = await applyOperation(payload(name), { session: SESSION })
    expect(results).toEqual([{ label: payload(name).summary, ok: false, reason: PROPOSAL_DECISION_REFUSAL }])
    expect(callOperation).not.toHaveBeenCalled()
  })
})

describe('an operation off the office door (ADR-0122, amendment of 2026-10-21)', () => {
  it.each(['organization-instructions-set', 'platform-lesson-update'])(
    'is refused like an unknown name when %s is proposed or applied',
    async (name) => {
      expect(findOperation(name), `${name} is still catalogued`).toBeDefined()
      expect(() => requireProposableOperation(payload(name))).toThrow(`The operation ${name} no longer exists`)
      const results = await applyOperation(payload(name), { session: SESSION })
      expect(results).toEqual([{ label: payload(name).summary, ok: false, reason: `The operation ${name} no longer exists` }])
      expect(callOperation).not.toHaveBeenCalled()
    },
  )
})

describe('an accepted card reaches its route as that card', () => {
  it('passes the proposal id, so a decision the route records says it came from a card', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: {} })
    const results = await applyOperation(payload('project-rename'), { session: SESSION, proposalId: 'prop-1' })
    expect(results).toEqual([{ label: payload('project-rename').summary, ok: true }])
    expect(vi.mocked(callOperation).mock.calls[0]?.slice(3)).toEqual(['person', { proposalId: 'prop-1' }])
  })

  it('keeps the answer only for an operation that says so', async () => {
    const body = { status: 'filed', document: { complete: false } }
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body })
    const filed = await applyOperation(payload('cad-publish'), { session: SESSION })
    expect(filed).toEqual([{ label: payload('cad-publish').summary, ok: true, answer: body }])
    expect((await applyOperation(payload('project-rename'), { session: SESSION }))[0]).not.toHaveProperty('answer')
  })

  it('leaves out a field the operation never took, which a card filed before that was refused may still carry', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: {} })
    const filed = { ...payload('project-rename'), input: { ...payload('project-rename').input, body: { name: 'Haus Linde', colour: 'red' } } }
    await applyOperation(filed, { session: SESSION })
    expect(vi.mocked(callOperation).mock.calls[0]?.[1]).toEqual({ ...filed.input, body: { name: 'Haus Linde' } })
    expect(() => requireProposableOperation(filed)).toThrow(/has no field "colour"/)
  })
})
