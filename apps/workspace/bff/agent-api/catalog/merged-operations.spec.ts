/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { AGENT_KIND } from '@/lib/agent-kind'
import { needsThePerson } from '../confirmation'
import { metaToolsFor } from '../discovery'
import { outlineSchemaOf } from '../discovery-input-schema'
import { agentWritesOf, isExposedTo, isOnDoor, isPinnedForAgent, pinnedToolName } from '../exposure'
import type { AgentPrincipal } from '../principal'
import { routeCall } from '../variants'
import { findDoorOperation, findOperation } from './index'
import { projectCheck, projectGet, projectIntakeChange, projectList, projectUpdate } from './project-operations'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'
import { documentRevisionGet, documentVersionGet, issueChange, issueGet, issueImport, reviewChange } from './review-operations'

describe('project operations', () => {
  const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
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

  function routeOf(op: Parameters<typeof routeCall>[0], input: Record<string, unknown>): string {
    const call = routeCall(op, input)
    if ('refusal' in call) throw new Error(call.refusal)
    return call.op.name
  }

  describe('the project operations run exactly one route per call', () => {
    it('keep the old reads as defaults: project-list lists, project-get reads the row', () => {
      expect(routeOf(projectList, { query: { nameContains: 'Holz' } })).toBe('project-list')
      expect(routeOf(projectGet, { params: { id: PROJECT } })).toBe('project-get')
    })

    it('take each view, set, check and act to its route', () => {
      expect(routeOf(projectList, { list: 'same-address', query: { label: 'Hauptplatz 1' } })).toBe('project-same-address-list')
      expect(routeOf(projectList, { list: 'other-projects', body: {} })).toBe('cross-project-projects')
      expect(routeOf(projectGet, { view: 'intake', params: { id: PROJECT } })).toBe('project-intake-get')
      expect(routeOf(projectGet, { view: 'document-roles', params: { id: PROJECT } })).toBe('document-role-list')
      expect(routeOf(projectGet, { view: 'brief', body: { projectId: PROJECT } })).toBe('cross-project-brief')
      expect(routeOf(projectUpdate, { set: 'person-erase', params: { id: PROJECT, personId: 'p1' } })).toBe('project-person-delete')
      expect(routeOf(projectCheck, { check: 'classification', params: { id: PROJECT } })).toBe('classification-evaluate')
      expect(routeOf(projectIntakeChange, { act: 'reading-record', params: { id: PROJECT } })).toBe('project-intake-reading-record')
    })

    it('refuse a write without its discriminator, naming every value and the next call', () => {
      const refused = routeCall(projectUpdate, { params: { id: PROJECT }, body: { name: 'Neu' } })
      expect(refused).toEqual({ refusal: expect.stringContaining('project-update needs set: one of name, status, start-month') })
      expect(refused).toEqual({ refusal: expect.stringContaining('describe-operation with { name: "project-update", variant }') })
      const finish: Parameters<typeof routeCall>[1] = { params: { id: PROJECT }, ...{ act: 'finish' } }
      expect(routeCall(projectIntakeChange, finish)).toEqual({
        refusal: expect.stringContaining('got "finish" for act'),
        unknownValue: true,
      })
    })

    it('show the discriminator first in the outline, one line per value', () => {
      const outline = outlineSchemaOf(projectUpdate, Object.keys(projectUpdate.variants)) as { properties: Record<string, { description?: string }>; required: string[] }
      expect(Object.keys(outline.properties)[0]).toBe('set')
      expect(outline.properties.set?.description).toContain('person-add: Add a name to the project record’s people list (grants no access)')
      expect(outline.required).toEqual(['set'])
    })
  })

  describe('the project operations judge the variant the input picks', () => {
    it('asks the person before deleting a project or erasing a person, and for the base confirmation, not for a rename', () => {
      const update = (input: Record<string, unknown>) => needsThePerson(outside, { operation: 'project-update', input })
      expect(update({ set: 'delete', params: { id: PROJECT }, body: { confirmName: 'Haus' } })).toBe(true)
      expect(update({ set: 'person-erase', params: { id: PROJECT, personId: 'p1' } })).toBe(true)
      expect(update({ set: 'base-confirm', params: { id: PROJECT }, body: {} })).toBe(true)
      expect(update({ set: 'name', params: { id: PROJECT }, body: { name: 'Neu' } })).toBe(false)
    })

    it('answers the merged name at the door and the old route names behind it', () => {
      expect(findDoorOperation('project-get')).toBe(projectGet)
      expect(findOperation('project-get')?.path).toBe('/api/projects/[id]')
      expect(findOperation('project-rename')?.name).toBe('project-rename')
    })
  })

  describe('exposure of an operation named like its default route', () => {
    it('judges the merged name by its variants and each route by its own row, without recursing', () => {
      expect(isOnDoor('project-list')).toBe(true)
      expect(isExposedTo('external', 'project-list')).toBe(true)
      expect(isExposedTo('external', 'cross-project-projects')).toBe(false)
      expect(isExposedTo('agent', 'cross-project-projects')).toBe(true)
      expect(isExposedTo('agent', 'project-update')).toBe(true)
      expect(isExposedTo('agent', 'project-base-confirm')).toBe(false)
    })

    it('names the routes of a direct-writing variant in the in-product agent’s call-operation, never an op#variant key', () => {
      const text = metaToolsFor({ actor: AGENT_KIND })['call-operation'].description
      expect(text).toContain('project-intake-reading-record, project-intake-reading-withdraw')
      expect(text).not.toContain('#')
    })
  })
})

describe('review operations', () => {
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
})
