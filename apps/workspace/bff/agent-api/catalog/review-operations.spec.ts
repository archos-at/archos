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
import { documentRevisionGet, documentVersionGet, issueChange, issueGet, issueImport, reviewChange } from './review-operations'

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
  it('resolves an issue through annotation-update, without the act', () => {
    const params = { id: DOCUMENT, annotationId: 'a1' }
    const body = { status: 'resolved' }
    expect(routed(issueChange, { act: 'update', params, body })).toEqual({
      name: 'annotation-update',
      input: { params, body },
      variant: 'update',
    })
  })

  it('imports issues from a list, a BCF file or an answer, by from', () => {
    expect(routed(issueImport, { from: 'list', params: { id: DOCUMENT }, body: { annotations: [] } }).name).toBe(
      'annotation-batch-create',
    )
    expect(routed(issueImport, { from: 'answer', params: { id: 'c1' } }).name).toBe('answer-annotation-create')
    expect(routeCall(issueImport, { params: { id: DOCUMENT } })).toEqual({
      refusal: expect.stringContaining('needs from: one of list, bcf, answer'),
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
  it('asks the person before deleting an issue, not before resolving one', () => {
    const remove = { act: 'delete', params: { id: DOCUMENT, annotationId: 'a1' } }
    const resolve = { act: 'update', params: { id: DOCUMENT, annotationId: 'a1' }, body: { status: 'resolved' } }
    expect(needsThePerson(agent, { operation: 'issue-change', input: remove })).toBe(true)
    expect(needsThePerson(agent, { operation: 'issue-change', input: resolve })).toBe(false)
  })

  it('keeps annotation_create a pinned tool of its own and the canvas writes direct, under their variant rows', () => {
    expect(variantKeyOfRoute('annotation-create')).toBeUndefined()
    expect(variantKeyOfRoute('annotation-batch-create')).toBe('issue-import#list')
    expect(isPinnedForAgent('annotation-create')).toBe(true)
    expect(pinnedToolName('annotation-create')).toBe('annotation_create')
    expect(agentWritesOf('annotation-update')).toBe('direct')
    expect(agentWritesOf('document-version-fork')).toBe('direct')
    expect(agentWritesOf('annotation-batch-create')).toBe('direct')
    expect(agentWritesOf('document-version-approve')).toBe('propose')
  })
})

describe('routeNamesOfRow', () => {
  it('reads an exposure row as the routes it runs', () => {
    expect(routeNamesOfRow('issue-import#list')).toEqual(['annotation-batch-create'])
    expect(routeNamesOfRow('folder-change#create')).toEqual(['project-folder-create', 'office-shelf-folder-create'])
    expect(routeNamesOfRow('project-get')).toEqual(['project-get'])
  })
})
