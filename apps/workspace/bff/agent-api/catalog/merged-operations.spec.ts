/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { inboxGet, memoryChange, memoryGet, peopleList, personalMemoryChange, proposalChange, proposalGet } from './collaboration-operations'
import { AGENT_KIND } from '@/lib/agent-kind'
import { needsThePerson } from '../confirmation'
import { metaToolsFor } from '../discovery'
import { outlineSchemaOf } from '../discovery-input-schema'
import { agentWritesOf, isAnyValueOfferedTo, isOnDoor } from '../exposure'
import { type MergedOperation, variantRoutesOf } from '../operation'
import type { AgentPrincipal } from '../principal'
import { routeCall } from '../variants'
import { findDoorOperation, findOperation } from './index'
import { projectCheck, projectGet, projectIntakeChange, projectList, projectUpdate } from './project-operations'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'
import { documentRevisionGet, documentVersionGet, issueChange, issueGet, issueImport, reviewChange } from './review-operations'
import type { OperationInput } from '../dispatch'
import { agentAsk, conversationChange, conversationGet, conversationMessageChange, feedbackChange, feedbackGet } from './conversation-operations'
import { visibleRoute, visibleVariants } from '../policy'
import { bimModelGet } from './bim-operations'
import { skillChange, skillGet, taskChange, taskGet } from './task-operations'
import { inboundMailChange, mailGet, mailThreadChange } from './mail-operations'
import { baseKnowledgeChange, baseKnowledgeDecide, baseKnowledgeGet, knowledgeGet, normSort } from './knowledge-operations'
import {
  designSystemChange,
  designSystemGet,
  organizationChange,
  organizationGet,
  organizationSettingsGet,
  preferenceChange,
  preferenceGet,
} from './organization-operations'
import { documentFind, documentGet, documentList, documentRead, documentReingest, documentUpdate, documentUpload, documentUploadBatch } from './document-operations'
import { accessChange, controlChange, organizationSecretChange } from './sensitive-operations'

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
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }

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
      expect(refused).toMatchObject({ refusal: expect.stringContaining('project-update needs set: one of name, status, start-month') })
      expect(refused).toMatchObject({ refusal: expect.stringContaining('describe-operation with { name: "project-update", variant }') })
      const finish: Parameters<typeof routeCall>[1] = { params: { id: PROJECT }, ...{ act: 'finish' } }
      expect(routeCall(projectIntakeChange, finish)).toMatchObject({ refusal: expect.stringContaining('got "finish" for act'),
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
      expect(isAnyValueOfferedTo('person', 'project-list')).toBe(true)
      expect(isAnyValueOfferedTo('person', 'cross-project-projects')).toBe(true)
      expect(isAnyValueOfferedTo('turn', 'cross-project-projects')).toBe(true)
      expect(isAnyValueOfferedTo('turn', 'project-update')).toBe(true)
      expect(isAnyValueOfferedTo('turn', 'project-intake-reading-needs')).toBe(true)
      expect(isAnyValueOfferedTo('person', 'project-intake-reading-needs')).toBe(false)
    })

    it('names the routes of a direct-writing variant in the in-product agent’s call-operation, never an op#variant key', () => {
      const text = metaToolsFor({ credential: 'turn' })['call-operation'].description
      expect(text).toContain('project-intake-reading-propose, project-intake-reading-record, project-intake-reading-withdraw')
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
  const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }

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
      expect(routeCall(issueImport, { params: { id: DOCUMENT } })).toMatchObject({ refusal: expect.stringContaining('needs from: one of list, bcf, answer') })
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
      expect(routeCall(reviewChange, { params: { id: DOCUMENT } })).toMatchObject({ refusal: expect.stringContaining('needs act: one of start, change, respond, meeting-start') })
    })
  })

  describe('a review variant keeps the rules of its route', () => {
    it('asks the person before deleting an issue, not before resolving one', () => {
      const remove = { act: 'delete', params: { id: DOCUMENT, annotationId: 'a1' } }
      const resolve = { act: 'update', params: { id: DOCUMENT, annotationId: 'a1' }, body: { status: 'resolved' } }
      expect(needsThePerson(agent, { operation: 'issue-change', input: remove })).toBe(true)
      expect(needsThePerson(agent, { operation: 'issue-change', input: resolve })).toBe(false)
    })

    it('offers annotation-create to the agent through the door and keeps the canvas writes direct, under their variant rows', () => {
      expect(variantKeyOfRoute('annotation-create')).toBeUndefined()
      expect(variantKeyOfRoute('annotation-batch-create')).toBe('issue-import#list')
      expect(isAnyValueOfferedTo('turn', 'annotation-create')).toBe(true)
      expect(agentWritesOf('annotation-create')).toBe('direct')
      expect(agentWritesOf('annotation-update')).toBe('direct')
      expect(agentWritesOf('document-version-fork')).toBe('direct')
      expect(agentWritesOf('annotation-batch-create')).toBe('direct')
      expect(agentWritesOf('document-version-approve')).toBe('propose')
    })
  })

  describe('routeNamesOfRow', () => {
    it('reads an exposure row as the routes it runs', () => {
      expect(routeNamesOfRow('issue-import#list')).toEqual(['annotation-batch-create'])
      expect(routeNamesOfRow('folder-change#create')).toEqual([
        'project-folder-create',
        'office-shelf-folder-create',
        'personal-shelf-folder-create',
      ])
      expect(routeNamesOfRow('project-get')).toEqual(['project-get'])
    })
  })
})

describe('conversation operations', () => {
  const CONVERSATION = 's_5b1e7c2a_9d4f_4c3b_8a6e_2f1d0c9b8a7e'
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
  const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }

  type Given = OperationInput & { readonly act?: string; readonly view?: string }

  function routed(op: Parameters<typeof routeCall>[0], input: Given) {
    const call = routeCall(op, input)
    if ('refusal' in call) throw new Error(call.refusal)
    return { name: call.op.name, input: call.input, variant: call.variant }
  }

  describe('the conversation operations run one route per call', () => {
    it('reads one conversation by default, so an old conversation-get call still reads one', () => {
      expect(routed(conversationGet, { params: { id: CONVERSATION } })).toEqual({
        name: 'conversation-get',
        input: { params: { id: CONVERSATION } },
        variant: 'one',
      })
      expect(routed(conversationGet, { view: 'messages', params: { id: CONVERSATION } }).name).toBe('conversation-message-list')
      expect(routed(conversationGet, { view: 'draft-pdf', params: { id: CONVERSATION }, query: { path: 'a.docx' } }).name).toBe(
        'conversation-draft-rendition-get',
      )
    })

    it('files a draft through conversation-draft-file, without the act', () => {
      const body = { path: 'Aktenvermerk.docx' }
      expect(routed(conversationMessageChange, { act: 'draft-file', params: { id: CONVERSATION }, body })).toEqual({
        name: 'conversation-draft-file',
        input: { params: { id: CONVERSATION }, body },
        variant: 'draft-file',
      })
    })

    it('asks by default, so a call without act still asks', () => {
      expect(routed(agentAsk, { body: { question: 'Welche Gebäudeklasse?' } }).name).toBe('agent-ask-create')
      expect(routed(agentAsk, { act: 'cancel', params: { id: 'ask_1' } }).name).toBe('agent-ask-cancel')
    })

    it('reads the person’s own feedback by default, and the office’s by view', () => {
      expect(routed(feedbackGet, {}).name).toBe('feedback-report-list')
      expect(routed(feedbackGet, { view: 'office' }).name).toBe('feedback-office-report-list')
    })

    it('refuses a conversation-change or feedback-change without an act, naming the acts', () => {
      expect(routeCall(conversationChange, { params: { id: CONVERSATION } })).toMatchObject({ refusal: expect.stringContaining('needs act: one of create, open-for-document, update') })
      expect(routeCall(feedbackChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of report, reply') })
    })
  })

  describe('a conversation variant keeps the rules of its route', () => {
    it('asks the person before deleting a conversation, not before starting one', () => {
      const remove: Given = { act: 'delete', params: { id: CONVERSATION } }
      const start: Given = { act: 'create', body: { id: CONVERSATION } }
      expect(needsThePerson(agent, { operation: 'conversation-change', input: remove })).toBe(true)
      expect(needsThePerson(agent, { operation: 'conversation-change', input: start })).toBe(false)
    })

    it('offers conversation-draft-file to the agent through the door, a direct write under its variant row', () => {
      expect(variantKeyOfRoute('conversation-draft-file')).toBe('conversation-message-change#draft-file')
      expect(routeNamesOfRow('conversation-message-change#draft-file')).toEqual(['conversation-draft-file'])
      expect(isAnyValueOfferedTo('turn', 'conversation-draft-file')).toBe(true)
      expect(agentWritesOf('conversation-draft-file')).toBe('direct')
    })

    it('keeps agent-ask-create answering under its old name', () => {
      expect(variantKeyOfRoute('agent-ask-create')).toBe('agent-ask#ask')
      expect(routeNamesOfRow('agent-ask#ask')).toEqual(['agent-ask-create'])
    })
  })
})

describe('collaboration operations', () => {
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
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
  const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }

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
      expect(routeCall(peopleList, {})).toMatchObject({ refusal: expect.stringContaining('needs of: one of project-members, folder-access') })
    })

    it('reads the inbox by default', () => {
      expect(routed(inboxGet, {}).name).toBe('inbox-list')
      expect(routed(inboxGet, { view: 'summary' }).name).toBe('inbox-summary-get')
    })

    it('reads and writes memory by scope and act', () => {
      expect(routed(memoryGet, { scope: 'project', params: { id: PROJECT } }).name).toBe('project-memory-list')
      expect(routed(memoryGet, { scope: 'personal' }).name).toBe('personal-memory-list')
      expect(routeCall(memoryGet, {})).toMatchObject({ refusal: expect.stringContaining('needs scope: one of project, personal, organization') })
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
})

describe('task operations', () => {
  const PROJECT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'

  type Given = OperationInput & { readonly act?: string; readonly view?: string }

  function routed(op: Parameters<typeof routeCall>[0], input: Given) {
    const call = routeCall(op, input)
    if ('refusal' in call) throw new Error(call.refusal)
    return { name: call.op.name, input: call.input, variant: call.variant }
  }

  describe('the task and skill operations run one route per call', () => {
    it('reads one task by default, so an old task-get call still reads one', () => {
      expect(routed(taskGet, { params: { id: PROJECT, taskId: 't1' } })).toEqual({
        name: 'task-get',
        input: { params: { id: PROJECT, taskId: 't1' } },
        variant: 'one',
      })
      expect(routed(taskGet, { view: 'runs', params: { id: PROJECT } }).name).toBe('project-task-run-list')
      expect(routed(taskGet, { view: 'run', params: { id: PROJECT, runId: 'r1' } }).name).toBe('task-run-get')
    })

    it('hands work over through task-delegate, without the act', () => {
      const body = { kind: 'document', goal: 'Baubeschreibung entwerfen' }
      expect(routed(taskChange, { act: 'delegate', params: { id: PROJECT }, body })).toEqual({
        name: 'task-delegate',
        input: { params: { id: PROJECT }, body },
        variant: 'delegate',
      })
    })

    it('reads one skill by default, so the door’s own skill read keeps working', () => {
      expect(routed(skillGet, { params: { name: 'stair-check' } }).name).toBe('skill-get')
      expect(routed(skillGet, { view: 'search', query: { query: 'Stiegen' } }).name).toBe('skill-search')
    })

    it('refuses a task-change or skill-change without an act, naming the acts', () => {
      expect(routeCall(taskChange, { params: { id: PROJECT } })).toMatchObject({ refusal: expect.stringContaining('needs act: one of delegate, create, update, delete, run') })
      expect(routeCall(skillChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of create, update, delete') })
    })
  })

  describe('a task or skill variant keeps the row of its route', () => {
    it('keeps task-delegate a direct write of the in-product agent, under its variant row', () => {
      expect(variantKeyOfRoute('task-delegate')).toBe('task-change#delegate')
      expect(routeNamesOfRow('task-change#delegate')).toEqual(['task-delegate'])
      expect(agentWritesOf('task-delegate')).toBe('direct')
    })

    it('offers skill-get and skill-change, while their withheld routes stay off the door', () => {
      expect(isOnDoor('skill-get')).toBe(true)
      expect(isOnDoor('skill-change')).toBe(true)
      expect(isOnDoor('skill-review')).toBe(false)
      expect(isOnDoor('skill-curated-set-enabled')).toBe(false)
    })
  })
})

describe('office operations', () => {
  const PROJECT = '7a2c4e6f-1b3d-4f5a-9c8e-0d2b4f6a8c1e'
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
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
  const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }

  type Given = OperationInput & { readonly act?: string; readonly view?: string }

  function routed(op: Parameters<typeof routeCall>[0], input: Given) {
    const call = routeCall(op, input)
    if ('refusal' in call) throw new Error(call.refusal)
    return { name: call.op.name, input: call.input, variant: call.variant }
  }

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

  describe('the mail, knowledge and office operations run one route per call', () => {
    it('takes each mail view and act to its route, without the discriminator', () => {
      expect(routed(mailGet, { view: 'held', params: { id: PROJECT } })).toEqual({
        name: 'inbound-mail-list',
        input: { params: { id: PROJECT } },
        variant: 'held',
      })
      expect(routed(mailGet, { view: 'thread', params: { id: PROJECT, threadId: 't1' } }).name).toBe('mail-thread-get')
      expect(routed(inboundMailChange, { act: 'file', params: { id: PROJECT, mailId: 'm1' }, body: {} }).name).toBe('inbound-mail-file')
      expect(routed(mailThreadChange, { act: 'import-cancel', params: { id: PROJECT, importId: 'i1' } }).name).toBe('mail-import-cancel')
    })

    it('reads one entry or one design system by default, so an old call by that name still reads one', () => {
      expect(routed(baseKnowledgeGet, { params: { id: 'e1' } }).name).toBe('base-knowledge-get')
      expect(routed(designSystemGet, { params: { id: 'd1' } }).name).toBe('design-system-get')
      expect(routed(organizationSettingsGet, {}).name).toBe('organization-settings-get')
      expect(routed(knowledgeGet, { view: 'norm-register' }).name).toBe('norm-list')
      expect(routed(organizationGet, { view: 'holds' }).name).toBe('hold-list')
      expect(routed(preferenceGet, { view: 'saved-searches' }).name).toBe('saved-search-list')
    })

    it('refuses a read without a view and a write without an act, naming the values', () => {
      expect(routeCall(mailGet, { params: { id: PROJECT } })).toMatchObject({ refusal: expect.stringContaining('needs view: one of address, held, held-one') })
      expect(routeCall(knowledgeGet, {})).toMatchObject({ refusal: expect.stringContaining('needs view: one of corpus, corpus-document, coverage') })
      expect(routeCall(inboundMailChange, { params: { id: PROJECT } })).toMatchObject({ refusal: expect.stringContaining('needs act: one of file, dismiss, restore') })
      expect(routeCall(baseKnowledgeChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of propose, update, check') })
      expect(routeCall(baseKnowledgeDecide, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of confirm, licence, report') })
      expect(routeCall(normSort, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of recognize, settle, place-project') })
      expect(routeCall(organizationChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of conventions-decide, hold-place') })
      expect(routeCall(designSystemChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of create, update, file-put') })
      expect(routeCall(preferenceChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of saved-search-create') })
    })
  })

  describe('an office variant keeps the rules of its route', () => {
    it('asks the person before filing held mail, not before restoring it', () => {
      const change = (input: Given) => needsThePerson(outside, { operation: 'inbound-mail-change', input })
      expect(change({ act: 'file', params: { id: PROJECT, mailId: 'm1' }, body: {} })).toBe(true)
      expect(change({ act: 'restore', params: { id: PROJECT, mailId: 'm1' } })).toBe(false)
    })

    it('serves each caller only the variants its rows offer it', () => {
      expect(routedFor(outside, mailGet, { view: 'held-text', params: { id: PROJECT, mailId: 'm1' } })).toBe('refused')
      expect(routedFor(inProduct, mailGet, { view: 'held-text', params: { id: PROJECT, mailId: 'm1' } })).toBe('refused')
      expect(routedFor(outside, normSort, { act: 'settle', body: {} })).toBe('base-knowledge-settle')
      expect(routedFor(outside, mailGet, { view: 'held-original', params: { id: PROJECT, mailId: 'm1' } })).toBe('refused')
      expect(routedFor(inProduct, normSort, { act: 'settle', body: {} })).toBe('base-knowledge-settle')
      expect(routedFor(inProduct, normSort, { act: 'recognize', body: {} })).toBe('base-knowledge-recognize')
      expect(routedFor(outside, organizationChange, { act: 'budget-set', body: {} })).toBe('refused')
    })

    it('keeps each route under its variant row', () => {
      expect(variantKeyOfRoute('hold-list')).toBe('organization-get#holds')
      expect(variantKeyOfRoute('inbound-mail-file')).toBe('inbound-mail-change#file')
      expect(routeNamesOfRow('norm-sort#place-project')).toEqual(['project-norm-place'])
    })

    it('keeps an operation whose every variant is withheld off the door', () => {
      expect(isOnDoor('organization-settings-get')).toBe(false)
      expect(isOnDoor('organization-get')).toBe(true)
      expect(isOnDoor('preference-get')).toBe(true)
      expect(isOnDoor('preference-change')).toBe(true)
    })

    it('answers the merged name at the door and the old route names behind it', () => {
      expect(findDoorOperation('mail-get')).toBe(mailGet)
      expect(findOperation('inbound-mail-list')?.name).toBe('inbound-mail-list')
      expect(findOperation('design-system-get')?.name).toBe('design-system-get')
    })
  })
})

describe('document operations', () => {
  const DOCUMENT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'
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
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
  const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }

  type Given = OperationInput & { readonly act?: string; readonly view?: string; readonly how?: string; readonly as?: string; readonly mode?: string }

  function routed(op: Parameters<typeof routeCall>[0], input: Given) {
    const call = routeCall(op, input)
    if ('refusal' in call) throw new Error(call.refusal)
    return { name: call.op.name, input: call.input, variant: call.variant }
  }

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

  describe('the document operations run one route per call', () => {
    it('keep an old call by the names document-list, document-get, document-upload and document-reingest on its route', () => {
      expect(routed(documentList, { query: { projectId: PROJECT } })).toEqual({
        name: 'document-list',
        input: { query: { projectId: PROJECT } },
        variant: 'documents',
      })
      expect(routed(documentGet, { params: { id: DOCUMENT } }).name).toBe('document-get')
      expect(routed(documentUpload, { body: { files: [], fields: { projectId: PROJECT } } }).name).toBe('document-upload')
      expect(routed(documentReingest, { params: { id: DOCUMENT } }).name).toBe('document-reingest')
      expect(findDoorOperation('document-list')).toBe(documentList)
      expect(findOperation('document-delete')?.name).toBe('document-delete')
    })

    it('take each value to its route, without the discriminator', () => {
      expect(routed(documentList, { view: 'sheets', params: { id: PROJECT } }).name).toBe('project-sheet-list')
      expect(routed(documentList, { view: 'deletions' }).name).toBe('deletion-list')
      expect(routed(documentGet, { view: 'download', params: { id: DOCUMENT }, query: { format: 'pdf' } })).toEqual({
        name: 'document-download',
        input: { params: { id: DOCUMENT }, query: { format: 'pdf' } },
        variant: 'download',
      })
      expect(routed(documentRead, { how: 'rooms-export', params: { id: DOCUMENT } }).name).toBe('document-rooms-export')
      expect(routed(documentFind, { mode: 'similar-passage', body: { document: DOCUMENT, passage: 'Fluchtweg' } }).name).toBe(
        'passage-similar-search',
      )
      expect(routed(documentUpload, { as: 'revision', params: { id: DOCUMENT }, body: { files: [] } }).name).toBe(
        'document-revision-upload',
      )
      expect(routed(documentUpload, { as: 'base-knowledge', body: { files: [] } }).name).toBe('base-knowledge-upload')
      const draftFile = { files: [{ name: 'Grundriss.pdf', mimeType: 'application/pdf', contentBase64: 'JVBERi0=' }], fields: { ifMatch: 'h1' } }
      expect(routed(documentUpload, { as: 'draft', params: { id: DOCUMENT, versionId: 'v2' }, body: draftFile })).toEqual({
        name: 'document-version-file-replace',
        input: { params: { id: DOCUMENT, versionId: 'v2' }, body: draftFile },
        variant: 'draft',
      })
      expect(routed(documentUploadBatch, { act: 'seal', params: { id: DOCUMENT }, body: { unchanged: 0, failed: 0 } }).name).toBe(
        'upload-batch-seal',
      )
      expect(routed(documentUpdate, { act: 'role-clear', params: { id: PROJECT, bindingId: 'b1' } }).name).toBe('document-role-clear')
      expect(routed(documentReingest, { act: 'reindex-project', params: { id: PROJECT } }).name).toBe('project-reindex')
    })

    it('refuse a document-update, document-read or document-find without its discriminator, naming each value', () => {
      expect(routeCall(documentUpdate, { params: { id: DOCUMENT } })).toMatchObject({ refusal: expect.stringContaining('document-update needs act: one of rename, move, tags, archive') })
      expect(routeCall(documentRead, { params: { id: DOCUMENT } })).toMatchObject({ refusal: expect.stringContaining('needs how: one of text') })
      expect(routeCall(documentFind, { body: { names: ['Plan.pdf'] } })).toMatchObject({ refusal: expect.stringContaining('needs mode: one of name, name-match') })
    })
  })

  describe('a document variant keeps the rules and the row of its route', () => {
    it('asks the person before deleting a document, for good or to the bin as a folder is, not before renaming one', () => {
      const update = (input: Given) => needsThePerson(outside, { operation: 'document-update', input })
      expect(update({ act: 'delete-permanently', params: { id: DOCUMENT } })).toBe(true)
      expect(update({ act: 'bin', params: { id: DOCUMENT } })).toBe(true)
      expect(update({ act: 'rename', params: { id: DOCUMENT }, body: { displayName: 'Plan EG' } })).toBe(false)
    })

    it('keeps the thumbnail link off the door and the drawing reads for whom their rows offer them', () => {
      expect(variantKeyOfRoute('document-thumbnail-get')).toBe('document-get#thumbnail')
      expect(isAnyValueOfferedTo('person', 'document-thumbnail-get')).toBe(false)
      expect(routedFor(outside, documentGet, { view: 'thumbnail', params: { id: DOCUMENT } })).toBe('refused')
      expect(routedFor(outside, documentRead, { how: 'calibrations', params: { id: DOCUMENT } })).toBe('refused')
      expect(routedFor(inProduct, documentGet, { view: 'status', params: { id: DOCUMENT } })).toBe('document-status')
    })

    it('offers the measure value to every caller alike, our agent’s turn included, under its own row', () => {
      expect(variantKeyOfRoute('document-measure')).toBe('document-read#measure')
      expect(routeNamesOfRow('document-read#measure')).toEqual(['document-measure'])
      expect(isAnyValueOfferedTo('turn', 'document-measure')).toBe(true)
      expect(isAnyValueOfferedTo('person', 'document-measure')).toBe(true)
    })

    it('offers every document operation on the door', () => {
      for (const op of [documentList, documentGet, documentRead, documentFind, documentUpload, documentUploadBatch, documentUpdate, documentReingest]) {
        expect(isOnDoor(op.name), op.name).toBe(true)
      }
    })
  })
})

describe('sensitive operations', () => {
  const PROJECT = '9c1e3a5b-7d2f-4e6a-8b0c-1d3f5a7b9c2e'
  const DOCUMENT = '2e4a6c8b-0d1f-4a3c-9e5b-7d9f1b3a5c8e'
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
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
  const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }

  type Given = OperationInput & { readonly act?: string }

  function routed(op: Parameters<typeof routeCall>[0], input: Given) {
    const call = routeCall(op, input)
    if ('refusal' in call) throw new Error(call.refusal)
    return { name: call.op.name, input: call.input, variant: call.variant }
  }

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

  describe('the sensitive operations run one route per call', () => {
    it('takes each access act to its route, without the act', () => {
      const body = { organizationMembershipId: 'om_2', roleSlug: 'project-viewer' }
      expect(routed(accessChange, { act: 'member-add', params: { id: PROJECT }, body })).toEqual({
        name: 'project-member-add',
        input: { params: { id: PROJECT }, body },
        variant: 'member-add',
      })
      const resource = { resourceType: 'conversation', resourceId: 'c1' }
      expect(routed(accessChange, { act: 'grant', params: resource, body: {} }).name).toBe('sharing-grant-add')
      expect(routed(accessChange, { act: 'grant-change', params: resource, body: {} }).name).toBe('sharing-grant-update')
      expect(routed(accessChange, { act: 'revoke', params: { ...resource, subjectUserId: 'u2' } }).name).toBe('sharing-grant-revoke')
      expect(routed(accessChange, { act: 'visibility', params: resource, body: {} }).name).toBe('sharing-visibility-set')
      expect(routed(accessChange, { act: 'folder-access', params: { id: PROJECT, folderId: 'f1' }, body: {} }).name).toBe(
        'project-folder-access-set',
      )
      expect(routed(accessChange, { act: 'role-delete', params: { slug: 'bauleitung' } }).name).toBe('organization-role-delete')
      expect(routed(accessChange, { act: 'guest-revoke', params: { id: DOCUMENT, linkId: 'l1' } }).name).toBe('review-guest-link-revoke')
    })

    it('takes each control and secret act to its route, the two upload screening policies apart', () => {
      expect(routed(controlChange, { act: 'hold-release', params: { id: 'h1' } })).toEqual({
        name: 'hold-release',
        input: { params: { id: 'h1' } },
        variant: 'hold-release',
      })
      expect(routed(controlChange, { act: 'quarantine-allow', params: { id: DOCUMENT } }).name).toBe('document-quarantine-allow')
      expect(routed(controlChange, { act: 'thread-follow', params: { id: PROJECT, threadId: 't1' }, body: {} }).name).toBe(
        'mail-thread-follow',
      )
      expect(routed(controlChange, { act: 'upload-screening', body: {} }).name).toBe('organization-upload-screening-set')
      expect(routed(controlChange, { act: 'project-upload-screening', params: { id: PROJECT }, body: {} }).name).toBe(
        'project-upload-screening-set',
      )
      expect(routed(controlChange, { act: 'zdr', body: { enabled: true } }).name).toBe('organization-zdr-set')
      expect(routed(organizationSecretChange, { act: 'list' }).name).toBe('organization-llm-credential-list')
      expect(routed(organizationSecretChange, { act: 'audit-portal-link' }).name).toBe('organization-audit-portal-link-create')
    })

    it('refuses a call without an act, naming the acts', () => {
      expect(routeCall(accessChange, { params: { id: PROJECT } })).toMatchObject({ refusal: expect.stringContaining('access-change needs act: one of member-add, member-remove, grant') })
      expect(routeCall(controlChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of hold-release, quarantine-allow') })
      expect(routeCall(organizationSecretChange, {})).toMatchObject({ refusal: expect.stringContaining('needs act: one of list, create, verify') })
    })
  })

  describe('a sensitive variant keeps the row and the sensitivity of its route', () => {
    it('keeps each route under its variant row, with one sensitivity class per operation', () => {
      expect(variantKeyOfRoute('project-member-add')).toBe('access-change#member-add')
      expect(variantKeyOfRoute('mail-thread-follow')).toBe('control-change#thread-follow')
      expect(routeNamesOfRow('organization-secret-change#provider-mode')).toEqual(['organization-llm-provider-mode-set'])
      const classes = (op: MergedOperation) => new Set(variantRoutesOf(op).map((route) => route.sensitivity))
      expect(classes(accessChange)).toEqual(new Set(['access']))
      expect(classes(controlChange)).toEqual(new Set(['control']))
      expect(classes(organizationSecretChange)).toEqual(new Set(['secret']))
    })

    it('offers every client what its rows offer, and a turn, which earns no grant, none of it', () => {
      expect(isAnyValueOfferedTo('person', 'project-member-add')).toBe(true)
      expect(isAnyValueOfferedTo('turn', 'project-member-add')).toBe(true)
      expect(visibleVariants(inProduct, accessChange)).toEqual([])
      expect(visibleVariants(inProduct, controlChange)).toEqual([])
      expect(isAnyValueOfferedTo('person', 'hold-release')).toBe(true)
      expect(isAnyValueOfferedTo('person', 'organization-zdr-set')).toBe(false)
      expect(isAnyValueOfferedTo('person', 'organization-llm-credential-list')).toBe(false)
    })

    it('refuses every sensitive act to a caller without the office’s opt-in, and a withheld one as if it did not exist', () => {
      expect(routedFor(outside, accessChange, { act: 'member-add', params: { id: PROJECT }, body: {} })).toBe('refused')
      expect(routedFor(inProduct, accessChange, { act: 'member-add', params: { id: PROJECT }, body: {} })).toBe('refused')
      expect(routedFor(outside, controlChange, { act: 'hold-release', params: { id: 'h1' } })).toBe('refused')
      const zdr: Given = { act: 'zdr', body: {} }
      expect(visibleRoute(outside, controlChange, zdr)).toMatchObject({ refusal: 'control-change is not offered here',
        code: 'UNKNOWN_OPERATION',
      })
    })

    it('keeps access-change and control-change on the door and the office’s secrets off it', () => {
      expect(isOnDoor('access-change')).toBe(true)
      expect(isOnDoor('control-change')).toBe(true)
      expect(isOnDoor('organization-secret-change')).toBe(false)
    })

    it('answers the merged name at the door and the old route names behind it', () => {
      expect(findDoorOperation('access-change')).toBe(accessChange)
      expect(findOperation('sharing-grant-add')?.name).toBe('sharing-grant-add')
      expect(findOperation('organization-web-search-set')?.sensitivity).toBe('control')
    })
  })
})
