// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/langfuse/tool-call-trace', () => ({ recordToolCallTrace: vi.fn(async () => undefined) }))

import { captureServer } from '@/lib/analytics/posthog-server'
import { recordToolCallTrace } from '@/lib/langfuse/tool-call-trace'
import type { AgentPrincipal } from './principal'
import { sessionSourceOf } from './call-origin'
import { recordOperationCalled } from './telemetry'

const principal = (actor: AgentPrincipal['actor'], clientId: string | null): AgentPrincipal =>
  ({ actor, credential: actor === 'external_agent' ? 'person' : 'turn', clientId, scopes: [], session: {} }) as unknown as AgentPrincipal

describe('sessionSourceOf', () => {
  test('the in-product agent in a person chat is the UI', () => {
    const inProduct: AgentPrincipal['actor'] = 'in_product' as AgentPrincipal['actor']
    expect(sessionSourceOf({ principal: principal(inProduct, null) })).toBe('ui')
  })

  test('an outside agent on an OAuth client is mcp', () => {
    expect(sessionSourceOf({ principal: principal('external_agent', 'client_1') })).toBe('mcp')
  })

  test('an outside agent whose token names no client is a script', () => {
    expect(sessionSourceOf({ principal: principal('external_agent', null) })).toBe('script')
  })
})

describe('agent_operation_called', () => {
  const ctx = { principal: { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session: { userId: 'u', organizationId: 'o' } } as unknown as AgentPrincipal }
  const call = (operation: string) => recordOperationCalled(ctx, { operation, domain: 'folders', decision: 'run', status: 200, startedAt: Date.now() })

  test('names the merged operation and the variant a route ran as, the old name included', () => {
    call('office-shelf-folder-create')
    expect(vi.mocked(captureServer).mock.calls.at(-1)?.[0].properties).toMatchObject({ operation: 'folder-change', variant: 'create' })
    expect(vi.mocked(recordToolCallTrace).mock.calls.at(-1)?.[0]).toMatchObject({ operation: 'folder-change', variant: 'create' })
  })

  test('leaves an operation without variants as it is', () => {
    call('project-create')
    expect(vi.mocked(captureServer).mock.calls.at(-1)?.[0].properties).toMatchObject({ operation: 'project-create', variant: null })
  })
})
