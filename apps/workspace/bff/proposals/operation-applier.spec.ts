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
import type { ConnectorAnswer } from '@/lib/connectors/wire'
import { MAX_OUTSIDE_ANSWER_CHARS } from '@/lib/agent-api/operation'
import { applyOperation, PROPOSAL_DECISION_OPERATIONS, PROPOSAL_DECISION_REFUSAL, requireProposableOperation } from './operation-applier'
import type { OperationPayload } from './types'

const SESSION = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const DECISIONS = ['proposal-apply', 'proposal-dismiss', 'agent-change-undo']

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
    expect(filed).toEqual([{ label: payload('cad-publish').summary, ok: true, keptAnswer: body }])
    expect((await applyOperation(payload('project-rename'), { session: SESSION }))[0]).not.toHaveProperty('keptAnswer')
  })

  it('leaves out a field the operation never took, which a card filed before that was refused may still carry', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: {} })
    const filed = { ...payload('project-rename'), input: { ...payload('project-rename').input, body: { name: 'Haus Linde', colour: 'red' } } }
    await applyOperation(filed, { session: SESSION })
    expect(vi.mocked(callOperation).mock.calls[0]?.[1]).toEqual({ ...filed.input, body: { name: 'Haus Linde' } })
    expect(() => requireProposableOperation(filed)).toThrow(/has no field "colour"/)
  })
})

describe('what a person set on the card of a task', () => {
  const task: OperationPayload = {
    ...payload('task-create'),
    input: { ...payload('task-create').input, body: { name: 'Offene Punkte', prompt: 'Sammle sie.', brief: { output: { format: 'excel' } } } },
  }

  it('goes into the call that creates it', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 201, ok: true, body: {} })
    await applyOperation(task, { session: SESSION, task: { start: true, scope: 'me', approverUserId: 'user_mia' } })
    expect(vi.mocked(callOperation).mock.calls[0]?.[1]).toMatchObject({
      body: { start: true, brief: { output: { format: 'excel' }, scope: 'me', approverUserId: 'user_mia' } },
    })
  })

  it('changes nothing about any other operation', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: {} })
    const rename = { ...payload('project-rename'), input: { ...payload('project-rename').input, body: { name: 'Haus Linde' } } }
    await applyOperation(rename, { session: SESSION, task: { start: true } })
    expect(vi.mocked(callOperation).mock.calls[0]?.[1]).toEqual(rename.input)
  })
})

describe('a route that refuses an accepted card', () => {
  const refused = (body: unknown) => {
    vi.mocked(callOperation).mockResolvedValue({ status: 409, ok: false, body })
    return applyOperation(payload('project-rename'), { session: SESSION })
  }
  const label = payload('project-rename').summary

  it('keeps its reason code beside its words, so the card can say it in the person’s language', async () => {
    const body = { error: 'Notion does not accept the sign-in.', code: 'CONNECTOR_SIGNED_OUT', details: { reason: 'connector-signed-out', connector: 'Notion' } }
    expect(await refused(body)).toEqual([{ label, ok: false, reason: 'Notion does not accept the sign-in.', reasonCode: 'connector-signed-out' }])
  })

  it.each([
    ['no details', { error: 'Taken.' }],
    ['details without a reason', { error: 'Taken.', details: { name: 'Haus Linde' } }],
    ['a reason that is no text', { error: 'Taken.', details: { reason: 7 } }],
    ['an empty reason', { error: 'Taken.', details: { reason: ' ' } }],
  ])('keeps only its words where it gives %s', async (_what, body) => {
    expect(await refused(body)).toEqual([{ label, ok: false, reason: 'Taken.' }])
  })
})

describe('what an outside service answered to an accepted call', () => {
  const call: OperationPayload = {
    operation: 'connector-call',
    input: { params: { id: '6f1c2b8e-3d4a-4b6c-8d7e-9f0a1b2c3d4e' }, body: { tool: 'create_page', arguments: { title: 'Protokoll' } } },
    summary: 'Create a page in Notion',
  }
  const answers = (answer: Partial<ConnectorAnswer>) => {
    const body: ConnectorAnswer = { id: '6f1c2b8e-3d4a-4b6c-8d7e-9f0a1b2c3d4e', connector: 'Notion', tool: 'create_page', title: 'Create page', text: 'Page created', failed: false, cut: false, ...answer }
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body })
    return applyOperation(call, { session: SESSION })
  }

  it('is kept with the result, clipped', async () => {
    expect(await answers({})).toEqual([{ label: call.summary, ok: true, from: 'Notion', tool: 'Create page', answer: 'Page created' }])
    const [long] = await answers({ text: 'x'.repeat(MAX_OUTSIDE_ANSWER_CHARS * 2) })
    expect(long?.answer?.length).toBeLessThanOrEqual(MAX_OUTSIDE_ANSWER_CHARS)
    expect(long?.cut).toBe(true)
    expect(await answers({ text: '' })).toEqual([{ label: call.summary, ok: true, from: 'Notion', tool: 'Create page' }])
  })

  it('says that it is cut where the service’s answer already was', async () => {
    expect(await answers({ cut: true })).toEqual([{ label: call.summary, ok: true, from: 'Notion', tool: 'Create page', answer: 'Page created', cut: true }])
  })

  it('is a failure where the service says so', async () => {
    const [refused] = await answers({ failed: true, text: 'No such\nworkspace' })
    expect(refused).toEqual({
      label: call.summary,
      ok: false,
      reason: 'Notion reports that it did not work: No such\nworkspace',
      reasonCode: 'connector-refused',
      answer: 'No such\nworkspace',
    })
    expect(await answers({ failed: true, text: '' })).toEqual([expect.not.objectContaining({ answer: expect.anything() })])
  })

  it('keeps every fault the service found, so the agent can correct them all at once', async () => {
    const faults = Array.from({ length: 20 }, (_, at) => `pages.${at}.title: expected a text, received nothing`).join('\n')
    const [refused] = await answers({ failed: true, text: faults })
    expect(refused?.reason).toContain(faults)
  })
})
