/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { personalMemoryChange, proposalChange } from './collaboration-operations'
import { AGENT_KIND } from '@/lib/agent-kind'
import { needsThePerson } from '../confirmation'
import { metaToolsFor } from '../discovery'
import { isAnyValueOfferedTo, isOnDoor } from '../exposure'
import { type MergedOperation, variantRoutesOf } from '../operation'
import type { AgentPrincipal } from '../principal'
import { routeCall } from '../variants'
import { findDoorOperation, findOperation } from './index'
import { projectGet } from './project-operations'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'
import type { OperationInput } from '../dispatch'
import { callDecision, canSee, visibleRoute, visibleVariants } from '../policy'
import { mailGet } from './mail-operations'
import { normSort } from './knowledge-operations'
import {
  organizationChange,
  preferenceChange,
  preferenceGet,
} from './organization-operations'
import { documentGet, documentRead } from './document-operations'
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
      const text = metaToolsFor({ credential: 'turn' })['call-operation']!.description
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

  describe('a review variant keeps the rules of its route', () => {
    it('asks the person before deleting an issue, not before resolving one', () => {
      const remove = { act: 'delete', params: { id: DOCUMENT, annotationId: 'a1' } }
      const resolve = { act: 'update', params: { id: DOCUMENT, annotationId: 'a1' }, body: { status: 'resolved' } }
      expect(needsThePerson(agent, { operation: 'issue-change', input: remove })).toBe(true)
      expect(needsThePerson(agent, { operation: 'issue-change', input: resolve })).toBe(false)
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

  describe('a conversation variant keeps the rules of its route', () => {
    it('asks the person before deleting a conversation, not before starting one', () => {
      const remove: Given = { act: 'delete', params: { id: CONVERSATION } }
      const start: Given = { act: 'create', body: { id: CONVERSATION } }
      expect(needsThePerson(agent, { operation: 'conversation-change', input: remove })).toBe(true)
      expect(needsThePerson(agent, { operation: 'conversation-change', input: start })).toBe(false)
    })
  })
})

describe('collaboration operations', () => {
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

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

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
  })
})

describe('task operations', () => {

  describe('a task or skill variant keeps the row of its route', () => {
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

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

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

    it('keeps an operation whose every variant is withheld off the door', () => {
      expect(isOnDoor('organization-settings-get')).toBe(false)
      expect(isOnDoor('organization-get')).toBe(true)
      expect(isOnDoor('preference-get')).toBe(true)
      expect(isOnDoor('preference-change')).toBe(true)
    })
  })
})

describe('document operations', () => {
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
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
  const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }

  type Given = OperationInput & { readonly act?: string; readonly view?: string; readonly how?: string; readonly as?: string; readonly mode?: string }

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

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
  })
})

describe('sensitive operations', () => {
  const PROJECT = '9c1e3a5b-7d2f-4e6a-8b0c-1d3f5a7b9c2e'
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

  function routedFor(principal: AgentPrincipal, op: Parameters<typeof routeCall>[0], input: Given): string {
    const call = visibleRoute(principal, op, input)
    return 'refusal' in call ? 'refused' : call.op.name
  }

  describe('a sensitive variant keeps the row and the sensitivity of its route', () => {
    it('holds one sensitivity class per operation', () => {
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
  })
})

describe('connector operations', () => {
  const session = {
    userId: 'user_eval',
    email: 'eval@example.test',
    name: 'Eval',
    accessToken: '',
    organizationId: 'org_eval',
    organizationMembershipId: 'om_eval',
    role: 'admin' as const,
    permissions: [],
    featureFlags: ['connectors'],
  }
  const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
  const ourAgent: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }
  const connectorValues = (principal: AgentPrincipal) =>
    [preferenceGet, preferenceChange].flatMap((op) => visibleVariants(principal, op).filter((value) => value.startsWith('connector')))

  beforeAll(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
  afterAll(() => vi.unstubAllEnvs())

  it('lets our own agent’s turn alone go to a service: to find, call or read again its tools', () => {
    const shared = ['connectors', 'connector', 'connector-chat', 'connector-directory', 'connector-sign-out', 'connector-remove']
    expect(connectorValues(outside).sort()).toEqual([...shared].sort())
    expect(connectorValues(ourAgent).sort()).toEqual([...shared, 'connector-tools', 'connector-call', 'connector-tools-refresh'].sort())
  })

  it('lets a tool call run at once and puts signing out and removing on a card', () => {
    const decides = (name: string) => callDecision(ourAgent, findOperation(name)!)
    expect(['connector-call', 'connector-tools-refresh'].map(decides)).toEqual(['run', 'run'])
    expect(['connector-sign-out', 'connector-remove'].map(decides)).toEqual(['propose', 'propose'])
  })

  it.each(['connector-add', 'connector-sign-in', 'connector-setting-set', 'connector-chat-set', 'organization-member-connectors-set'])(
    'offers %s to no agent: only a person adds a connector or loosens what one may do',
    (route) => {
      for (const principal of [outside, ourAgent]) expect(canSee(principal, findOperation(route)!)).toBe(false)
    },
  )

  it('offers nothing of it to an office without the feature', () => {
    for (const principal of [outside, ourAgent]) {
      expect(connectorValues({ ...principal, session: { ...session, featureFlags: [] } })).toEqual([])
    }
  })
})
