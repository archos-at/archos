/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
import { callOperationTool, describeOperation, searchOperations } from './discovery'
import { visibleBackendOperations, visibleOperations, visibleVariants } from './policy'
import { documentRead } from './catalog/document-operations'
import { drawingChange, reviewChange } from './catalog/review-operations'
import type { AgentPrincipal } from './principal'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'

const MEASURING = ['drawing-measure'] as const

const MEASURING_READS = ['rooms', 'rooms-export', 'measure'] as const
const DOCUMENT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'

const personOf = (featureFlags: string[]): AgentPrincipal => ({
  actor: 'external_agent',
  credential: 'person',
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
const ctx = (principal: AgentPrincipal) => ({ principal })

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
    expect(found(holding, 'measure distance area rooms PDF drawing')).toEqual(
      expect.arrayContaining(['document-read', 'drawing-measure']),
    )
  })

  it('offers the values of an operation behind the flag only where the organization holds it', () => {
    expect(visibleVariants(without, documentRead)).toEqual(['text', 'page', 'page-sources', 'visual', 'model', 'drawings', 'drawings-pdf'])
    expect(visibleVariants(without, drawingChange)).toEqual(['draw', 'drawings-copy', 'drawing-delete'])
    expect(visibleVariants(holding, documentRead)).toEqual(expect.arrayContaining([...MEASURING_READS]))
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
      name: 'document-read',
      input: { how: 'measure', params: { id: DOCUMENT }, body: { page: 1, operation: 'distance', points: [[0.21, 0.4], [0.36, 0.4]] } },
    })
    expect(result.isError).toBeUndefined()
    expect(callOperation).toHaveBeenCalledWith(expect.objectContaining({ name: 'document-measure' }), expect.anything(), holding.session, 'agent', expect.anything())
    await callOperationTool(ctx(holding), { name: 'drawing-measure', input: { projectId: 'p1', operation: 'distance' } })
    expect(callBackendOperation).toHaveBeenCalledWith('drawing-measure', expect.anything(), holding.session, expect.anything())
    expect(describeOperation(ctx(holding), { name: 'drawing-change', variant: 'rooms-keep' }).isError).toBeUndefined()
  })
})

describe('the decision log of an office', () => {
  const values = (principal: AgentPrincipal) =>
    visibleOperations(principal).flatMap((op) =>
      ('variants' in op ? visibleVariants(principal, op) : [op.name]).filter((value) => /decision/.test(value) && !/decisions-settle/.test(value)).map((value) => `${op.name} ${value}`))

  it('is offered to no agent until the office holds it', () => {
    const logged = values(personOf([FEATURE_FLAGS.agentMcp, FEATURE_FLAGS.decisionLog])).filter((value) => !values(without).includes(value))
    expect(logged).toEqual(expect.arrayContaining(['project-get decisions', 'memory-change decision-record']))
    expect(values(without).filter((value) => /decision-record|project-get decisions/.test(value))).toEqual([])
  })
})

describe('an operation whose values sit behind feature flags the office does not hold', () => {
  const reviewing = personOf([FEATURE_FLAGS.agentMcp, FEATURE_FLAGS.reviewInvites, FEATURE_FLAGS.reviewMeetings])
  const GATED = ['start', 'meeting-start', 'meeting-change', 'meeting-record', 'minutes-save'] as const

  const describedText = (principal: AgentPrincipal) =>
    (describeOperation(ctx(principal), { name: 'review-change' }).structuredContent as { description: string }).description

  it('offers review-change with change and respond only', () => {
    expect(visibleVariants(without, reviewChange)).toEqual(['change', 'respond'])
    expect(visibleVariants(reviewing, reviewChange)).toEqual(expect.arrayContaining([...GATED]))
  })

  it('names in its description only the values the reader may run', () => {
    const text = describedText(without)
    for (const value of GATED) expect(text, value).not.toContain(`\`${value}\``)
    expect(text).toContain('`change`')
    const held = describedText(reviewing)
    for (const value of GATED) expect(held, value).toContain(`\`${value}\``)
  })

  it('refuses a value behind a flag by naming the flag, what to do, and the values that run here', async () => {
    const result = await callOperationTool(ctx(without), {
      name: 'review-change',
      input: { act: 'start', params: { id: DOCUMENT }, body: { people: [] }, idempotencyKey: 'k1' },
    })
    expect(result.isError).toBe(true)
    expect(problemOf(result)).toMatchObject({ status: 403, code: 'feature_disabled', type: 'urn:problem-type:feature-disabled' })
    const text = (result.content as { text: string }[])[0]?.text ?? ''
    expect(text).toContain('review-change with act start needs the review-invites feature')
    expect(text).toContain('tell the person it is off for their office')
    expect(text).toContain('Here review-change runs act: change, respond.')
    const meeting = await callOperationTool(ctx(without), { name: 'review-change', input: { act: 'minutes-save', params: { id: DOCUMENT } } })
    expect(problemOf(meeting)).toMatchObject({ status: 403, code: 'feature_disabled' })
    expect((meeting.content as { text: string }[])[0]?.text).toContain('needs the review-meetings feature')
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('refuses to describe a value behind a flag the same way', () => {
    const result = describeOperation(ctx(without), { name: 'review-change', variant: 'meeting-start' })
    expect(problemOf(result)).toMatchObject({ status: 403, code: 'feature_disabled' })
    expect(describeOperation(ctx(reviewing), { name: 'review-change', variant: 'meeting-start' }).isError).toBeUndefined()
  })

  it('still names an unknown value as unknown, with the values that run here', async () => {
    const result = await callOperationTool(ctx(without), { name: 'review-change', input: { act: 'open', params: { id: DOCUMENT } } })
    expect(problemOf(result)).toMatchObject({ status: 404, code: 'UNKNOWN_OPERATION' })
    expect((result.content as { text: string }[])[0]?.text).toContain('one of change, respond')
  })
})
