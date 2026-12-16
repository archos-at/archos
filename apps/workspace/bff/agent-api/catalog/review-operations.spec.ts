/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { needsThePerson } from '../confirmation'
import { agentWritesOf, isPinnedForAgent, pinnedToolName } from '../exposure'
import type { AgentPrincipal } from '../principal'
import { routeCall } from '../variants'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'
import { documentRevisionGet, documentVersionGet, issueChange, issueGet, reviewChange } from './review-operations'

const DOCUMENT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'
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
const agent: AgentPrincipal = { actor: 'external_agent', session, clientId: 'eval', scopes: [] }

function routed(op: Parameters<typeof routeCall>[0], input: Record<string, unknown>) {
  const call = routeCall(op, input)
  if ('refusal' in call) throw new Error(call.refusal)
  return { name: call.op.name, input: call.input, variant: call.variant }
}

describe('the review operations run one route per call', () => {
  it('places an issue through annotation-create, without the act', () => {
    const body = { page: 1, shape: 'point', x: 0.4, y: 0.3, body: 'Tür 90 cm?' }
    expect(routed(issueChange, { act: 'create', params: { id: DOCUMENT }, body })).toEqual({
      name: 'annotation-create',
      input: { params: { id: DOCUMENT }, body },
      variant: 'create',
    })
  })

  it('reads a document’s issues by default, and a project’s open points by view', () => {
    expect(routed(issueGet, { params: { id: DOCUMENT } }).name).toBe('annotation-list')
    expect(routed(issueGet, { view: 'project-list', params: { id: 'p1' } }).name).toBe('project-annotation-list')
  })

  it('keeps an old call by the name document-version-get or document-revision-get reading one version', () => {
    expect(routed(documentVersionGet, { params: { id: DOCUMENT, versionId: 'v1' } }).name).toBe('document-version-state-get')
    expect(routed(documentRevisionGet, { params: { id: DOCUMENT, versionId: 'v1' } }).name).toBe('document-revision-state-get')
    expect(routed(documentVersionGet, { view: 'list', params: { id: DOCUMENT } }).name).toBe('document-version-list')
  })

  it('refuses a review-change without an act, naming every act', () => {
    expect(routeCall(reviewChange, { params: { id: DOCUMENT } })).toEqual({
      refusal: expect.stringContaining('needs act: one of start, change, respond, meeting-start'),
    })
  })
})

describe('a review variant keeps the rules of its route', () => {
  it('asks the person before deleting an issue, not before placing one', () => {
    const remove = { act: 'delete', params: { id: DOCUMENT, annotationId: 'a1' } }
    const place = { act: 'create', params: { id: DOCUMENT }, body: { page: 1, shape: 'point', x: 0.1, y: 0.1, body: 'x' } }
    expect(needsThePerson(agent, { operation: 'issue-change', input: remove })).toBe(true)
    expect(needsThePerson(agent, { operation: 'issue-change', input: place })).toBe(false)
  })

  it('keeps annotation_create a pinned tool and the canvas writes direct, under their variant rows', () => {
    expect(variantKeyOfRoute('annotation-create')).toBe('issue-change#create')
    expect(isPinnedForAgent('annotation-create')).toBe(true)
    expect(pinnedToolName('annotation-create')).toBe('annotation_create')
    expect(agentWritesOf('annotation-update')).toBe('direct')
    expect(agentWritesOf('document-version-fork')).toBe('direct')
    expect(agentWritesOf('document-version-approve')).toBe('propose')
  })
})

describe('routeNamesOfRow', () => {
  it('reads an exposure row as the routes it runs', () => {
    expect(routeNamesOfRow('issue-change#create-many')).toEqual(['annotation-batch-create'])
    expect(routeNamesOfRow('folder-change#create')).toEqual(['project-folder-create', 'office-shelf-folder-create'])
    expect(routeNamesOfRow('project-get')).toEqual(['project-get'])
  })
})
