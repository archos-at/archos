/**
 * @vitest-environment node
 *
 * `skill-get` (ADR-0122, ADR-0223): an outside agent finds the office's
 * procedures through search-operations, and call-operation reaches the routes
 * its `view: search` and `view: one` name, as the person.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { findDoorOperation, findOperation } from '@/lib/agent-api/catalog'
import { searchOperations } from '@/lib/agent-api/discovery'
import { callOperation, type OperationInput } from '@/lib/agent-api/dispatch'
import { visibleRoute } from '@/lib/agent-api/policy'
import type { AgentPrincipal } from '@/lib/agent-api/principal'

vi.mock('@/lib/skills/service', () => ({ searchSkills: vi.fn(), readSkill: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/feature-flags')>()),
  requireSkillsEnabled: () => null,
}))

import { searchSkills } from '@/lib/skills/service'

const session = {
  userId: 'user-1',
  email: 'test@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member' as const,
  permissions: [],
  featureFlags: null,
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const agent: AgentPrincipal = { actor: 'piloti', credential: 'turn', clientId: null, scopes: [], session }

function operation(name: string) {
  const op = findOperation(name)
  if (!op) throw new Error(`${name} is not in the catalog`)
  return op
}

function found(principal: AgentPrincipal, query: string): string[] {
  const result = searchOperations({ principal }, { query })
  return (result.structuredContent as { operations: { name: string }[] }).operations.map((op) => op.name)
}

beforeEach(() => {
  vi.clearAllMocks()
})

function routed(principal: AgentPrincipal, input: OperationInput & { readonly view?: string }): string {
  const op = findDoorOperation('skill-get')
  if (!op) throw new Error('skill-get is not on the door')
  const route = visibleRoute(principal, op, input)
  return 'refusal' in route ? 'refused' : route.op.name
}

describe('an outside agent finds the office’s procedures on its own', () => {
  it('ranks skill-get first for the words an agent uses', () => {
    expect(found(outside, 'office procedure')[0]).toBe('skill-get')
    expect(found(outside, 'find skill').slice(0, 3)).toContain('skill-get')
    expect(found(outside, 'read skill').slice(0, 3)).toContain('skill-get')
  })

  it('reaches the search and one skill through skill-get, one skill by default', () => {
    expect(routed(outside, { view: 'search' })).toBe('skill-search')
    expect(routed(outside, { params: { name: 'stair-check' } })).toBe('skill-get')
  })

  it('does not run the search or one skill for the agent, which reads skills with its own read_file', () => {
    expect(found(agent, 'office procedure')).not.toContain('skill-search')
    expect(routed(agent, { view: 'search' })).toBe('refused')
    expect(routed(agent, { view: 'one', params: { name: 'stair-check' } })).toBe('refused')
    expect(routed(agent, { view: 'list' })).toBe('skill-list')
  })
})

describe('skill-search', () => {
  it('passes the words and the limit to the search, defaulting the limit', async () => {
    vi.mocked(searchSkills).mockResolvedValue({ skills: [], total: 0 })
    const result = await callOperation(operation('skill-search'), { query: { query: 'Stiegen prüfen', limit: 5 } }, session)
    expect(result.status).toBe(200)
    expect(searchSkills).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 'Stiegen prüfen', 5, undefined)
    await callOperation(operation('skill-search'), {}, session)
    expect(searchSkills).toHaveBeenLastCalledWith(expect.anything(), '', 10, undefined)
  })
})
