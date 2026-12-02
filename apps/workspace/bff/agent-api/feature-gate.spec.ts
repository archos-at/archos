/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(async () => ({ status: 200, ok: true, body: {} })),
}))
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(async () => ({ status: 200, ok: true, body: { result: 'ok' } })),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { callBackendOperation } from './backend-operations'
import { callOperation } from './dispatch'
import { recordOperationCalled } from './telemetry'
import { callOperationTool, describeOperation, searchOperations } from './discovery'
import { visibleBackendOperations, visibleOperations } from './policy'
import type { AgentPrincipal } from './principal'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'

const MEASURING = ['document-measure', 'document-rooms-keep', 'drawing-measure'] as const
const DOCUMENT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'

const personOf = (featureFlags: string[]): AgentPrincipal => ({
  actor: 'external_agent',
  clientId: 'c',
  scopes: [],
  session: {
    userId: 'user_1',
    email: 'a@example.test',
    name: null,
    accessToken: '',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'admin',
    permissions: [],
    featureFlags,
  },
})

const without = personOf([FEATURE_FLAGS.agentMcp])
const holding = personOf([FEATURE_FLAGS.agentMcp, FEATURE_FLAGS.drawingMeasure])
const ctx = (principal: AgentPrincipal) => ({ principal, mode: 'search' as const })

const offered = (principal: AgentPrincipal) =>
  new Set([...visibleOperations(principal), ...visibleBackendOperations(principal)].map((op) => op.name))

const found = (principal: AgentPrincipal, query: string) =>
  ((searchOperations(ctx(principal), { query, limit: 50 }).structuredContent as { operations: { name: string }[] })
    .operations ?? []).map((op) => op.name)

const problemOf = (result: { structuredContent?: unknown }) =>
  (result.structuredContent as { problem: { status: number; code: string; type: string } }).problem

beforeEach(() => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('an operation behind a feature flag on the door', () => {
  it('is offered, listed and found only where the organization holds the flag', () => {
    for (const name of MEASURING) {
      expect(offered(without).has(name), name).toBe(false)
      expect(offered(holding).has(name), name).toBe(true)
    }
    expect(found(without, 'measure distance area rooms PDF drawing')).not.toEqual(expect.arrayContaining(['document-measure']))
    expect(found(holding, 'measure distance area rooms PDF drawing')).toEqual(
      expect.arrayContaining(['document-measure', 'drawing-measure']),
    )
  })

  it('refuses a call without the flag as the route does, and never reaches the route', async () => {
    for (const name of ['document-measure', 'document-rooms-keep']) {
      const result = await callOperationTool(ctx(without), { name, input: { params: { id: DOCUMENT }, body: {} } })
      expect(result.isError, name).toBe(true)
      expect(problemOf(result), name).toMatchObject({ status: 403, code: 'feature_disabled', type: 'urn:problem-type:feature-disabled' })
    }
    const backend = await callOperationTool(ctx(without), { name: 'drawing-measure', input: { projectId: 'p1' } })
    expect(problemOf(backend)).toMatchObject({ status: 403, code: 'feature_disabled' })
    expect(problemOf(describeOperation(ctx(without), { name: 'document-measure' }))).toMatchObject({ code: 'feature_disabled' })
    expect(callOperation).not.toHaveBeenCalled()
    expect(callBackendOperation).not.toHaveBeenCalled()
  })

  it('runs the call through the route where the organization holds the flag', async () => {
    const result = await callOperationTool(ctx(holding), {
      name: 'document-measure',
      input: { params: { id: DOCUMENT }, body: { page: 1, operation: 'distance', points: [[0.21, 0.4], [0.36, 0.4]] } },
    })
    expect(result.isError).toBeUndefined()
    expect(callOperation).toHaveBeenCalledWith(expect.objectContaining({ name: 'document-measure' }), expect.anything(), holding.session, 'agent', expect.anything())
    await callOperationTool(ctx(holding), { name: 'drawing-measure', input: { projectId: 'p1' } })
    expect(callBackendOperation).toHaveBeenCalledWith('drawing-measure', expect.anything(), holding.session, expect.anything())
    expect(describeOperation(ctx(holding), { name: 'document-rooms-keep' }).isError).toBeUndefined()
  })

  it('records a describe refused for the flag as 403, and an unknown name still as 404', () => {
    describeOperation(ctx(without), { name: 'document-measure' })
    describeOperation(ctx(without), { name: 'no-such-operation' })
    expect(vi.mocked(recordOperationCalled).mock.calls.map(([, event]) => [event.operation, event.status])).toEqual([
      ['describe-operation', 403],
      ['describe-operation', 404],
    ])
  })
})
