/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { AGENT_KIND } from '@/lib/agent-kind'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { needsThePerson } from '../confirmation'
import type { OperationInput } from '../dispatch'
import { agentWritesOf, isOnDoor } from '../exposure'
import { visibleRoute } from '../policy'
import type { AgentPrincipal } from '../principal'
import { routeCall } from '../variants'
import { bimModelGet } from './bim-operations'
import {
  inboxGet,
  memoryChange,
  memoryGet,
  peopleList,
  personalMemoryChange,
  proposalChange,
  proposalGet,
} from './collaboration-operations'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'

const PROJECT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'
const PROPOSAL = '0c9b8a7e-2f1d-4c3b-8a6e-5b1e7c2a9d4f'
const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const outside: AgentPrincipal = { actor: 'external_agent', session, clientId: 'eval', scopes: [] }
const inProduct: AgentPrincipal = { actor: AGENT_KIND, session, clientId: null, scopes: [] }

type Given = OperationInput & { readonly act?: string; readonly view?: string; readonly of?: string; readonly scope?: string }

function routed(op: Parameters<typeof routeCall>[0], input: Given) {
  const call = routeCall(op, input)
  if ('refusal' in call) throw new Error(call.refusal)
  return { name: call.op.name, input: call.input, variant: call.variant }
}

function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
  const call = visibleRoute(principal, op, input)
  return 'refusal' in call ? 'refused' : call.op.name
}

describe('the collaboration operations run one route per call', () => {
  it('reads one proposal by default, so an old proposal-get call and the proposal card still read one', () => {
    expect(routed(proposalGet, { params: { id: PROPOSAL } })).toEqual({
      name: 'proposal-get',
      input: { params: { id: PROPOSAL } },
      variant: 'one',
    })
    expect(routed(proposalGet, { view: 'list' }).name).toBe('proposal-list')
  })

  it('lists the people of the request, and refuses without `of`, naming each list', () => {
    expect(routed(peopleList, { of: 'project-members', params: { id: PROJECT } })).toEqual({
      name: 'project-member-list',
      input: { params: { id: PROJECT } },
      variant: 'project-members',
    })
    expect(routed(peopleList, { of: 'organization' }).name).toBe('organization-member-list')
    expect(routeCall(peopleList, {})).toEqual({ refusal: expect.stringContaining('needs of: one of project-members, folder-access') })
  })

  it('reads the inbox by default', () => {
    expect(routed(inboxGet, {}).name).toBe('inbox-list')
    expect(routed(inboxGet, { view: 'summary' }).name).toBe('inbox-summary-get')
  })

  it('reads and writes memory by scope and act', () => {
    expect(routed(memoryGet, { scope: 'project', params: { id: PROJECT } }).name).toBe('project-memory-list')
    expect(routed(memoryGet, { scope: 'personal' }).name).toBe('personal-memory-list')
    expect(routeCall(memoryGet, {})).toEqual({ refusal: expect.stringContaining('needs scope: one of project, personal, organization') })
    expect(routed(memoryChange, { act: 'create', body: { scope: 'personal', content: 'Prefers Word' } }).name).toBe('memory-note-create')
    expect(routed(personalMemoryChange, { act: 'forget', body: { content: 'Prefers Word' } }).name).toBe('personal-memory-forget')
  })

  it('reads one BIM model by default, so an old bim-model-get call still reads one', () => {
    expect(routed(bimModelGet, { params: { modelId: 'm1' } }).name).toBe('bim-model-get')
    expect(routed(bimModelGet, { view: 'list', params: { id: PROJECT } }).name).toBe('bim-model-list')
  })
})

describe('a collaboration variant keeps the rules of its route', () => {
  it('asks the person before applying a proposal', () => {
    const apply: Given = { act: 'apply', params: { id: PROPOSAL } }
    expect(needsThePerson(outside, { operation: 'proposal-change', input: apply })).toBe(true)
  })

  it('serves an outside agent only the variants its rows offer it', () => {
    expect(routedFor(outside, proposalChange, { act: 'create', body: {} })).toBe('refused')
    expect(routedFor(outside, proposalChange, { act: 'dismiss', params: { id: PROPOSAL } })).toBe('proposal-dismiss')
    expect(routedFor(outside, personalMemoryChange, { act: 'create', body: {} })).toBe('refused')
    expect(routedFor(inProduct, proposalChange, { act: 'create', body: {} })).toBe('proposal-create')
  })

  it('keeps the inbox writes off the door: they are the person’s', () => {
    expect(isOnDoor('inbox-change')).toBe(false)
    expect(isOnDoor('inbox-get')).toBe(true)
  })

  it('keeps the in-product agent’s direct writes under their variant rows, named by route', () => {
    expect(variantKeyOfRoute('memory-note-create')).toBe('memory-change#create')
    expect(routeNamesOfRow('memory-change#create')).toEqual(['memory-note-create'])
    expect(agentWritesOf('memory-note-create')).toBe('direct')
    expect(agentWritesOf('personal-memory-forget')).toBe('direct')
    expect(agentWritesOf('proposal-create')).toBe('direct')
  })
})
