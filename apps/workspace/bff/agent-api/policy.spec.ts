/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./catalog', async () => {
  const { FAKE_OPERATIONS, fakeCatalog } = await import('./test-operations')
  return fakeCatalog(FAKE_OPERATIONS)
})

import { BACKEND_OPERATIONS } from './backend-operations'
import { FAKE_OPERATIONS } from './test-operations'
import {
  RENAMED_BACKEND_OPERATIONS,
  backendInputOf,
  SENSITIVE_SCOPE,
  SENSITIVE_SCOPE_ENFORCED_BY_WORKOS,
  callDecision,
  doorOfPrincipal,
  canSee,
  findVisibleBackendOperation,
  findVisibleOperation,
  isOnDoor,
  maySeeSensitive,
  visibleBackendOperations,
  visibleOperations,
} from './policy'
import type { AgentPrincipal } from './principal'
import { earnedGrant } from './sensitive-grant'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}

const person = (scopes: string[] = []): AgentPrincipal => ({ actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes })
const inProduct: AgentPrincipal = { actor: 'piloti', credential: 'turn', session, clientId: null, scopes: [] }
const op = (name: string) => FAKE_OPERATIONS.find((candidate) => candidate.name === name)!

describe('callDecision', () => {
  it('runs everything for a person; the route is the gate', () => {
    for (const operation of FAKE_OPERATIONS) expect(callDecision(person(), operation)).toBe('run')
  })

  it('lets the in-product agent read', () => {
    expect(callDecision(inProduct, op('project-list'))).toBe('run')
    expect(callDecision(inProduct, op('workspace-search'))).toBe('run')
  })

  it('turns every write by the in-product agent into a proposal', () => {
    expect(callDecision(inProduct, op('project-member-add'))).toBe('propose')
    expect(callDecision(inProduct, op('project-delete'))).toBe('propose')
    expect(callDecision(inProduct, op('project-folder-access-set'))).toBe('propose')
  })

  it('runs a write the exposure config lets the in-product agent make directly (agentWrites: direct)', () => {
    const mark = { ...op('project-member-add'), name: 'annotation-create' }
    expect(callDecision(inProduct, mark)).toBe('run')
    expect(callDecision(person(), mark)).toBe('run')
    expect(callDecision(inProduct, { ...mark, name: 'task-create' })).toBe('propose')
  })

  it('lets the in-product agent fork a draft and replace its text, and leaves filing and review to the person', () => {
    const write = op('project-member-add')
    expect(callDecision(inProduct, { ...write, name: 'document-version-fork' })).toBe('run')
    expect(callDecision(inProduct, { ...write, name: 'document-version-content-replace' })).toBe('run')
    for (const name of ['document-version-publish', 'document-version-submit', 'document-version-approve', 'document-revision-upload']) {
      expect(callDecision(inProduct, { ...write, name }), name).toBe('propose')
    }
  })
})

describe('visibleOperations', () => {
  const names = (principal: AgentPrincipal) => visibleOperations(principal).map((candidate) => candidate.name)

  it('hides a sensitive operation from an external agent without the step-up scope', () => {
    expect(names(person())).not.toContain('project-folder-access-set')
    expect(names(person())).toContain('project-member-add')
  })

  it('ignores the sensitive scope while WorkOS does not define and enforce it (M5)', () => {
    expect(SENSITIVE_SCOPE_ENFORCED_BY_WORKOS).toBe(false)
    expect(names(person([SENSITIVE_SCOPE]))).not.toContain('project-folder-access-set')
    expect(findVisibleOperation(person([SENSITIVE_SCOPE]), 'project-folder-access-set')).toBeUndefined()
  })

  it('hides it from the in-product agent, which may not even propose it (M4)', () => {
    expect(names(inProduct)).not.toContain('project-folder-access-set')
    expect(findVisibleOperation(inProduct, 'project-folder-access-set')).toBeUndefined()
  })

  it('keeps every platform operation off the office door, for everyone (H3): it has a door of its own', () => {
    const platformRead = { ...op('project-list'), name: 'platform-overview-get', domain: 'platform' as const }
    expect(isOnDoor(platformRead.name)).toBe(false)
    expect(canSee(inProduct, platformRead)).toBe(false)
    expect(canSee(person(), platformRead)).toBe(false)
  })

  it('offers the platform door what the config marks `platform`, and nothing else (ADR-0126)', () => {
    const platformRead = { ...op('project-list'), name: 'platform-overview-get', domain: 'platform' as const }
    const withheld = { ...platformRead, name: 'organization-model-config-get' }
    const operator = { ...person(), door: 'platform' as const }
    expect(isOnDoor(platformRead.name, 'platform')).toBe(true)
    expect(canSee(operator, platformRead)).toBe(true)
    expect(canSee(operator, withheld)).toBe(false)
    for (const operation of FAKE_OPERATIONS) expect(canSee(operator, operation), operation.name).toBe(false)
    expect(doorOfPrincipal(person())).toBe('office')
  })

  it('offers a withheld operation to nobody, as if it did not exist', () => {
    const withheld = { ...op('project-list'), name: 'organization-model-config-get' }
    expect(isOnDoor(withheld.name)).toBe(false)
    expect(isOnDoor(withheld.name, 'platform')).toBe(false)
    expect(canSee(inProduct, withheld)).toBe(false)
    expect(canSee(person(), withheld)).toBe(false)
    expect(findVisibleOperation(person(), 'organization-model-config-get')).toBeUndefined()
    expect(findVisibleOperation(person(), 'citation-format')).toBeUndefined()
  })

  it('offers a name the config does not know to nobody: no silent default', () => {
    const unknown = { ...op('project-list'), name: 'project-unlisted-thing' }
    expect(canSee(person(), unknown)).toBe(false)
    expect(canSee(inProduct, unknown)).toBe(false)
    expect(isOnDoor(unknown.name)).toBe(false)
  })

  it('hides the asks from the in-product agent, and only from it: the in-product agent never asks itself (ADR-0124)', () => {
    for (const name of ['agent-ask-create', 'agent-ask-get', 'agent-ask-cancel']) {
      const ask = { ...op('project-list'), name, domain: 'conversations' as const }
      expect(canSee(inProduct, ask), name).toBe(false)
      expect(canSee(person(), ask), name).toBe(true)
    }
  })
})

describe('the guards on a sensitive operation (ADR-0122, ADR-0225)', () => {
  const granted = (sensitiveGrant: AgentPrincipal['sensitiveGrant']): AgentPrincipal => ({ ...person([SENSITIVE_SCOPE]), sensitiveGrant })

  it('earns a class only from the organization’s opt-in, the scope, and the scope enforced', () => {
    expect(earnedGrant(['access'], [SENSITIVE_SCOPE], true)).toEqual(['access'])
    expect(earnedGrant(['access', 'secret'], [SENSITIVE_SCOPE], true)).toEqual(['access', 'secret'])
    expect(earnedGrant([], [SENSITIVE_SCOPE], true)).toEqual([])
    expect(earnedGrant(['access'], [], true)).toEqual([])
    expect(earnedGrant(['access'], [SENSITIVE_SCOPE], false)).toEqual([])
  })

  it('is off by default: an opted-in organization’s token with the scope earns nothing until WorkOS enforces it', () => {
    expect(earnedGrant(['access', 'secret'], [SENSITIVE_SCOPE])).toEqual([])
  })

  it('shows a sensitive operation only to a call that earned its class', () => {
    expect(maySeeSensitive(granted(['access']), 'access')).toBe(true)
    expect(maySeeSensitive(granted(['access']), 'secret')).toBe(false)
    expect(maySeeSensitive(granted([]), 'access')).toBe(false)
    expect(maySeeSensitive(granted(undefined), 'access')).toBe(false)
    expect(canSee(granted(['access', 'secret']), op('project-folder-access-set'))).toBe(true)
    expect(canSee(person([SENSITIVE_SCOPE]), op('project-folder-access-set'))).toBe(false)
  })

  it('gives a turn credential no grant, so the in-product agent sees none', () => {
    expect(inProduct.sensitiveGrant).toBeUndefined()
    expect(canSee(inProduct, op('project-folder-access-set'))).toBe(false)
  })
})

describe('backend operations', () => {
  it('are shown to a person and to the in-product agent alike', () => {
    expect(visibleBackendOperations(person()).map((o) => o.name)).toContain('files-browse')
    expect(findVisibleBackendOperation(person(), 'files-browse')?.name).toBe('files-browse')
    expect(findVisibleBackendOperation(inProduct, 'files-browse')?.name).toBe('files-browse')
  })

  it('offer the in-product agent every one, since it holds none as a native tool', () => {
    expect(visibleBackendOperations(inProduct).map((o) => o.name)).toEqual([
      'knowledge-search',
      'passage-read',
      'files-browse',
      'document-look',
      'ifc-measure',
      'dxf-measure',
      'law-lookup',
    ])
    expect(findVisibleBackendOperation(inProduct, 'law-lookup')?.name).toBe('law-lookup')
  })

  it('answer to a renamed one’s old name for one release, without listing it under that name', () => {
    expect(findVisibleBackendOperation(person(), 'knowledge-image-view')?.name).toBe('document-look')
    expect(visibleBackendOperations(person()).map((o) => o.name)).not.toContain('knowledge-image-view')
    expect(findVisibleBackendOperation(inProduct, 'knowledge-image-view')?.name).toBe('document-look')
    expect(findVisibleBackendOperation(person(), 'files-list')?.name).toBe('files-browse')
    for (const current of Object.values(RENAMED_BACKEND_OPERATIONS)) {
      expect(visibleBackendOperations(person()).map((o) => o.name)).toContain(current)
    }
  })

  it('take their arguments in the parts every other operation has, or beside them', () => {
    const flat = { query: 'OIB 2', shelf: 'base', excerpts: 8 }
    expect(backendInputOf('knowledge-search', { body: flat })).toEqual(flat)
    expect(backendInputOf('knowledge-search', { query: flat })).toEqual(flat)
    expect(backendInputOf('knowledge-search', { body: { query: 'OIB 2', excerpts: 1 }, shelf: 'base', excerpts: 8 })).toEqual(flat)
    expect(backendInputOf('knowledge-search', flat)).toEqual(flat)
    expect(backendInputOf('files-list', { body: { folder: 'Pläne' } })).toEqual(backendInputOf('files-list', { folder: 'Pläne' }))
  })

  it('name no argument of their own that is an object called params, query or body', () => {
    for (const op of BACKEND_OPERATIONS) {
      const properties = (op.inputSchema.properties ?? {}) as Record<string, { type?: unknown }>
      for (const part of ['params', 'query', 'body']) expect(properties[part]?.type ?? 'string', `${op.name}.${part}`).toBe('string')
    }
  })

  it('carry an old files-list input to the files-browse value that does the same', () => {
    expect(backendInputOf('files-list', { view: 'tree', folder: 'Einreichung/', depth: 3 })).toEqual({ how: 'tree', path: 'Einreichung', depth: 3 })
    expect(backendInputOf('files-list', { revisions_of: 'EP-01.pdf', compare_to: 'previous' })).toEqual({
      how: 'revisions',
      path: 'EP-01.pdf',
      compare_to: 'previous',
    })
    expect(backendInputOf('files-list', { revisions_of: 'EP-01.pdf', folder: 'Pläne' })).toEqual({ how: 'revisions', path: 'Pläne/EP-01.pdf' })
    expect(backendInputOf('files-list', { name_contains: 'Grundriss', sort: 'newest' })).toEqual({
      offset: 0,
      name_contains: 'Grundriss',
      sort: 'newest',
      how: 'list',
    })
    expect(backendInputOf('files-list', {})).toEqual({ offset: 0, how: 'list' })
    expect(backendInputOf('files-browse', { how: 'list' })).toEqual({ how: 'list' })
  })

  it('are not on the platform door: they read an office’s workspace', () => {
    const operator = { ...person(), door: 'platform' as const }
    expect(visibleBackendOperations(operator)).toEqual([])
    expect(findVisibleBackendOperation(operator, 'knowledge-search')).toBeUndefined()
  })
})
