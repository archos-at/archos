/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { folderChange, folderList } from './catalog/folder-operations'
import { needsThePerson } from './confirmation'
import { variantSchemaOf } from './discovery-input-schema'
import { OFFICE_SHELF } from './operation'
import type { AgentPrincipal } from './principal'
import { scriptCallRefusal } from './script-run'
import { routeCall, variantsOfRoutes } from './variants'
import { MERGED_OPERATIONS } from './catalog'
import { MERGED_ROUTES, variantOfRoute } from './catalog/merged-routes'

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
const agent: AgentPrincipal = { actor: 'external_agent', session, clientId: 'eval', scopes: [] }

function routed(op: Parameters<typeof routeCall>[0], input: Record<string, unknown>) {
  const call = routeCall(op, input)
  if ('refusal' in call) throw new Error(call.refusal)
  return { name: call.op.name, input: call.input, variant: call.variant }
}

function refusalOf(input: Record<string, unknown>) {
  return routeCall(folderChange, input)
}

describe('a call to folder-change goes to exactly one route', () => {
  it('takes the office shelf route for shelf office_shelf, without the shelf or the act', () => {
    expect(routed(folderChange, { act: 'create', shelf: OFFICE_SHELF, body: { name: 'Normen' } })).toEqual({
      name: 'office-shelf-folder-create',
      input: { body: { name: 'Normen' } },
      variant: 'create',
    })
  })

  it('takes the project route for a project id, which becomes params.id', () => {
    expect(
      routed(folderChange, { act: 'update', shelf: PROJECT, params: { folderId: 'f1' }, body: { name: 'Plan' } }),
    ).toEqual({
      name: 'project-folder-update',
      input: { params: { folderId: 'f1', id: PROJECT }, body: { name: 'Plan' } },
      variant: 'update',
    })
  })

  it('lists the folders when folder-list has no view', () => {
    expect(routed(folderList, { shelf: PROJECT }).name).toBe('project-folder-list')
    expect(routed(folderList, { view: 'bin', shelf: OFFICE_SHELF }).name).toBe('office-shelf-folder-bin-list')
  })

  it('refuses without an act or a shelf, naming what it needs', () => {
    expect(refusalOf({ shelf: PROJECT })).toEqual({
      refusal: expect.stringContaining('needs act: one of create, ensure, update, bin, restore, purge'),
    })
    expect(refusalOf({ act: 'drop', shelf: PROJECT })).toEqual({
      refusal: expect.stringContaining('got "drop" for act'),
    })
    expect(refusalOf({ act: 'create', body: { name: 'X' } })).toEqual({
      refusal: expect.stringContaining('needs shelf'),
    })
  })
})

describe('a variant of folder-change', () => {
  it('describes its own input: the route schema with the shelf in place of params.id', () => {
    const schema = variantSchemaOf(folderChange, 'update') as {
      properties: Record<string, { properties?: Record<string, unknown>; const?: string }>
      required: string[]
    }
    expect(schema.properties.act?.const).toBe('update')
    expect(Object.keys(schema.properties.params?.properties ?? {})).toEqual(['folderId'])
    expect(schema.required).toEqual(expect.arrayContaining(['act', 'shelf', 'params']))
  })

  it('asks the person for purge and not for create, and keeps purge out of a script', () => {
    const purge = { act: 'purge', shelf: PROJECT, params: { folderId: 'f1' } }
    const create = { act: 'create', shelf: PROJECT, body: { name: 'Fotos' } }
    expect(needsThePerson(agent, { operation: 'folder-change', input: purge })).toBe(true)
    expect(needsThePerson(agent, { operation: 'folder-change', input: create })).toBe(false)
    expect(scriptCallRefusal(agent, 'folder-change', purge)).toContain('does not run inside a script')
    expect(scriptCallRefusal(agent, 'folder-change', create)).toBeNull()
  })

  it('belongs to one operation only', () => {
    const twin = { ...folderList, name: 'folder-twin' as const }
    expect(() => variantsOfRoutes([folderList, twin])).toThrow('project-folder-list is a variant of two operations')
  })
})

describe('MERGED_ROUTES, the names-only layout that telemetry and exposure read', () => {
  it('names exactly the routes of every merged operation, under the same variant', () => {
    const declared = variantsOfRoutes(MERGED_OPERATIONS)
    for (const [route, of] of declared) {
      expect(variantOfRoute(route), route).toMatchObject({ operation: of.operation, variant: of.variant })
    }
    const named = Object.values(MERGED_ROUTES).flatMap((variants) =>
      Object.values(variants).flatMap((names) => (typeof names === 'string' ? [names] : [names.project, names.office])),
    )
    expect(named.toSorted()).toEqual([...declared.keys()].toSorted())
  })
})
