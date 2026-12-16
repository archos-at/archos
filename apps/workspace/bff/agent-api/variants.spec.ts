/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { folderChange, folderList } from './catalog/folder-operations'
import { needsThePerson } from './confirmation'
import { outlineSchemaOf, variantSchemaOf } from './discovery-input-schema'
import { OFFICE_SHELF } from './operation'
import type { AgentPrincipal } from './principal'
import { scriptCallRefusal } from './script-run'
import { mergeOperations, routeCall, variantsOfRoutes } from './variants'
import { MERGED_OPERATIONS } from './catalog'
import { MERGED_ROUTES, variantOfRoute } from './catalog/merged-routes'
import { foldersOperations } from './catalog/folders'
import { routeNamed } from './catalog/route-named'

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

describe('shelf belongs to the variants that are a shelf pair, not to the whole operation', () => {
  const route = <const N extends (typeof foldersOperations)[number]['name']>(name: N) => routeNamed(foldersOperations, name)
  const mixed = mergeOperations({
    name: 'folder-mixed',
    domain: 'folders',
    summary: 'A shelf pair and a single route under one name',
    description: 'For the spec only.',
    discriminator: 'view',
    variants: {
      folders: { summary: 'The shelf’s folders', project: route('project-folder-list'), office: route('office-shelf-folder-list') },
      run: route('root-sort-run-get'),
    },
  })
  type Schema = { properties: Record<string, { description?: string; properties?: Record<string, unknown> }>; required?: string[] }

  it('routes the single variant without a shelf, and the pair by its shelf', () => {
    expect(routed(mixed, { view: 'run', params: { runId: 'r1' } })).toEqual({
      name: 'root-sort-run-get',
      input: { params: { runId: 'r1' } },
      variant: 'run',
    })
    expect(routed(mixed, { view: 'folders', shelf: OFFICE_SHELF }).name).toBe('office-shelf-folder-list')
  })

  it('asks the pair for a shelf and refuses one on the single variant, naming the variant and the next call', () => {
    expect(routeCall(mixed, { view: 'folders' })).toEqual({
      refusal: expect.stringContaining('folder-mixed with view folders needs shelf'),
    })
    const refused = routeCall(mixed, { view: 'run', shelf: PROJECT, params: { runId: 'r1' } })
    expect(refused).toEqual({ refusal: expect.stringContaining('folder-mixed with view run takes no shelf') })
    expect(refused).toEqual({ refusal: expect.stringContaining('describe-operation with { name: "folder-mixed", variant: "run" }') })
  })

  it('outlines shelf as optional, saying which values take it', () => {
    const outline = outlineSchemaOf(mixed, ['folders', 'run']) as Schema
    expect(outline.required ?? []).not.toContain('shelf')
    expect(outline.properties.shelf?.description).toContain('with view folders only')
    expect((outlineSchemaOf(folderList, ['folders', 'bin']) as Schema).required).toContain('shelf')
  })

  it('gives shelf only to the pair’s own schema, and keeps the single route’s params whole', () => {
    const run = variantSchemaOf(mixed, 'run') as Schema
    expect(run.properties).not.toHaveProperty('shelf')
    expect(run.required ?? []).not.toContain('shelf')
    expect(Object.keys(run.properties.params?.properties ?? {})).toEqual(['runId'])
    const folders = variantSchemaOf(mixed, 'folders') as Schema
    expect(folders.required).toContain('shelf')
    expect(folders.properties).not.toHaveProperty('params')
  })
})
