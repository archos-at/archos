/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { fileRunChange, fileRunGet, fileRunStart } from './catalog/file-run-operations'
import { folderChange, folderList } from './catalog/folder-operations'
import { needsThePerson } from './confirmation'
import { outlineSchemaOf, variantSchemaOf } from './discovery-input-schema'
import { AGENT_KIND } from '@/lib/agent-kind'
import { describeOperation, searchOperations } from './discovery'
import { resolvePath, validateOperationInput } from './dispatch'
import { isRouteOfferedTo } from './exposure'
import {
  type MergedOperation,
  OFFICE_SHELF,
  PERSONAL_SHELF,
  type VariantRoutes,
  annotationsOf,
  descriptionOf,
  destructiveWhen,
  isDestructiveVariant,
  routesOf,
} from './operation'
import { visibleVariants } from './policy'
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
const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }

const asInput = (input: Record<string, unknown>): Parameters<typeof routeCall>[1] => input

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

  it('takes the caller’s own shelf route for shelf personal, every act and view of it', () => {
    expect(routed(folderChange, { act: 'update', shelf: PERSONAL_SHELF, params: { folderId: 'f1' }, body: { name: 'Wettbewerb' } })).toEqual({
      name: 'personal-shelf-folder-update',
      input: { params: { folderId: 'f1' }, body: { name: 'Wettbewerb' } },
      variant: 'update',
    })
    expect(routed(folderList, { shelf: PERSONAL_SHELF }).name).toBe('personal-shelf-folder-list')
    expect(routed(folderList, { view: 'bin', shelf: PERSONAL_SHELF }).name).toBe('personal-shelf-folder-bin-list')
    for (const [act, name] of [
      ['create', 'personal-shelf-folder-create'],
      ['ensure', 'personal-shelf-folder-ensure'],
      ['bin', 'personal-shelf-folder-delete'],
      ['restore', 'personal-shelf-folder-restore'],
      ['purge', 'personal-shelf-folder-bin-purge'],
    ] as const) {
      expect(routed(folderChange, { act, shelf: PERSONAL_SHELF }).name, act).toBe(name)
    }
  })

  it('refuses shelf personal on a variant that has no own-shelf route, naming the shelves it has', () => {
    expect(routeCall(fileRunStart, asInput({ kind: 'root-sort', shelf: PERSONAL_SHELF }))).toEqual({
      refusal: expect.stringContaining('has no "personal" shelf'),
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
      unknownValue: true,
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
      Object.values(variants).flatMap((names) =>
        typeof names === 'string' ? [names] : [names.project, names.office, ...('personal' in names ? [names.personal] : [])],
      ),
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
    expect(routeCall(mixed, asInput({ view: 'folders' }))).toEqual({
      refusal: expect.stringContaining('folder-mixed with view folders needs shelf'),
    })
    const refused = routeCall(mixed, asInput({ view: 'run', shelf: PROJECT, params: { runId: 'r1' } }))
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

describe('the file runs: one route per kind, the shelf only where a root is sorted', () => {
  const RUN = '6f1c2b8e-3d4a-4e5f-9a7b-1c2d3e4f5a6b'
  type Schema = { properties: Record<string, { description?: string; enum?: string[] }>; required?: string[] }

  it('starts each kind on its own route, the root sort on the shelf it names', () => {
    const items = { items: [{ kind: 'document', id: RUN }], folderId: null }
    expect(routed(fileRunStart, { kind: 'move', body: items })).toEqual({
      name: 'document-move-run-start',
      input: { body: items },
      variant: 'move',
    })
    expect(routed(fileRunStart, { kind: 'bin-entries', body: { scope: 'office_shelf', kind: 'purge' } }).name).toBe('bin-entry-run-start')
    expect(routed(fileRunStart, { kind: 'root-sort', shelf: PROJECT })).toEqual({
      name: 'project-root-sort-start',
      input: { params: { id: PROJECT } },
      variant: 'root-sort',
    })
    expect(routed(fileRunStart, { kind: 'root-sort', shelf: OFFICE_SHELF }).name).toBe('office-shelf-root-sort-start')
  })

  it('refuses a shelf on a copy, whose target names the shelf, instead of copying to the wrong one', () => {
    expect(routeCall(fileRunStart, asInput({ kind: 'copy', shelf: PROJECT, body: { documentIds: [RUN], folderId: null } }))).toEqual({
      refusal: expect.stringContaining('file-run-start with kind copy takes no shelf'),
    })
  })

  it('reads a run by its runId, a shelf root by its shelf, and the bin terms with nothing', () => {
    expect(routed(fileRunGet, { kind: 'bin', params: { runId: RUN } })).toEqual({
      name: 'document-bin-run-get',
      input: { params: { runId: RUN } },
      variant: 'bin',
    })
    expect(routed(fileRunGet, { kind: 'shelf-root', shelf: OFFICE_SHELF }).name).toBe('office-shelf-root-sort-get')
    expect(routed(fileRunGet, { kind: 'bin-terms' })).toEqual({ name: 'document-bin-terms-get', input: {}, variant: 'bin-terms' })
    expect(routeCall(fileRunGet, asInput({ kind: 'shelf-root' }))).toEqual({ refusal: expect.stringContaining('needs shelf') })
  })

  it('acts on a run by an act that names the kind, and refuses a missing act with every value and the next call', () => {
    expect(routed(fileRunChange, { act: 'undo-bin', params: { runId: RUN } }).name).toBe('document-bin-run-restore')
    expect(routed(fileRunChange, { act: 'apply-root-sort', params: { runId: RUN }, body: { keep: [] } }).name).toBe('root-sort-run-apply')
    const refused = routeCall(fileRunChange, { params: { runId: RUN } })
    expect(refused).toEqual({
      refusal: expect.stringContaining(
        'needs act: one of resolve-move, undo-move, resolve-copy, undo-copy, undo-bin, apply-root-sort, cancel-root-sort, undo-root-sort',
      ),
    })
    expect(refused).toEqual({ refusal: expect.stringContaining('describe-operation with { name: "file-run-change", variant }') })
  })

  it('outlines the discriminator first, one line per value, and shelf as optional for root-sort only', () => {
    const outline = outlineSchemaOf(fileRunStart, Object.keys(fileRunStart.variants)) as Schema
    expect(Object.keys(outline.properties)[0]).toBe('kind')
    expect(outline.properties.kind?.enum).toEqual(['move', 'copy', 'bin', 'bin-entries', 'root-sort'])
    expect(outline.properties.kind?.description).toContain('root-sort: Propose a folder for every loose file in a shelf root')
    expect(outline.required).toEqual(['kind'])
    expect(outline.properties.shelf?.description).toContain('with kind root-sort only')
  })

  it('asks the person before a bin or an emptied bin, not before a move', () => {
    const bin = { kind: 'bin', body: { documentIds: [RUN] } }
    const move = { kind: 'move', body: { items: [{ kind: 'document', id: RUN }], folderId: null } }
    expect(needsThePerson(agent, { operation: 'file-run-start', input: bin })).toBe(true)
    const purge = { kind: 'bin-entries', body: { scope: 'personal', kind: 'purge' } }
    expect(needsThePerson(agent, { operation: 'file-run-start', input: purge })).toBe(true)
    expect(needsThePerson(agent, { operation: 'file-run-start', input: move })).toBe(false)
  })
})

const external = agent
const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }

const EACH = MERGED_OPERATIONS.map((op): readonly [string, MergedOperation] => [op.name, op])

type Node = { description?: string; properties?: Record<string, Node> }

const outlineOf = (op: MergedOperation): Node => outlineSchemaOf(op, Object.keys(op.variants)) as Node

const routesOfValue = (op: MergedOperation, value: string) => routesOf(op.variants[value] as VariantRoutes)

describe('every merged operation’s outline', () => {
  it.each(EACH)('%s names each value with its summary', (_name, op) => {
    const lines = outlineOf(op).properties?.[op.discriminator]?.description ?? ''
    for (const value of Object.keys(op.variants)) expect(lines).toContain((op.variants[value] as VariantRoutes).summary)
  })

  it.each(EACH)('%s has no empty slot: a slot no value takes is left out', (_name, op) => {
    for (const slot of ['params', 'query', 'body'] as const) {
      const taken = Object.keys(op.variants).some((value) => (variantSchemaOf(op, value).properties as Record<string, unknown>)[slot] !== undefined)
      expect(outlineOf(op).properties?.[slot] !== undefined, slot).toBe(taken)
    }
  })

  it.each(EACH)('%s marks exactly its destructive values', (_name, op) => {
    const lines = `; ${outlineOf(op).properties?.[op.discriminator]?.description ?? ''}`
    for (const value of Object.keys(op.variants)) {
      const marked = lines.includes(`; ${value} (destructive):`)
      expect(marked).toBe(isDestructiveVariant((op.variants as Readonly<Record<string, VariantRoutes>>)[value]!))
    }
  })

  it.each(EACH)('%s marks every value that bins or deletes as destructive, whichever route it takes', (_name, op) => {
    const removes = /(^|-)(bin|delete|purge|erase|remove|clear|forget)(-|$)/
    for (const [value, routes] of Object.entries(op.variants as Readonly<Record<string, VariantRoutes>>)) {
      if (!removes.test(value) || value.startsWith('undo-')) continue
      if (routesOf(routes).every((route) => annotationsOf(route).readOnlyHint)) continue
      expect(isDestructiveVariant(routes), `${op.discriminator}: ${value}`).toBe(true)
    }
  })
})

describe('every merged operation’s examples', () => {
  it.each(EACH)('%s: each example names its value, routes, and is an input its route takes', (_name, op) => {
    for (const value of Object.keys(op.variants)) {
      for (const example of variantSchemaOf(op, value).examples as Record<string, unknown>[] | undefined ?? []) {
        expect(example[op.discriminator]).toBe(value)
        const routed = routeCall(op, example)
        if ('refusal' in routed) throw new Error(routed.refusal)
        expect(() => validateOperationInput(routed.op, routed.input)).not.toThrow()
        expect(() => resolvePath(routed.op, routed.input.params)).not.toThrow()
      }
    }
  })
})

describe('what a merged operation says to a caller who may not see every value', () => {
  const seen = (op: MergedOperation, value: string, caller: 'person' | 'turn') =>
    routesOfValue(op, value).every((route) => isRouteOfferedTo(caller, route.name))

  it.each(EACH)('%s names no value withheld from a caller who reads its text', (_name, op) => {
    const values = Object.keys(op.variants)
    for (const caller of ['person', 'turn'] as const) {
      const shown = values.filter((value) => seen(op, value, caller))
      if (shown.length === 0) continue
      for (const value of values.filter((candidate) => !seen(op, candidate, caller))) {
        expect(op.summary).not.toContain(`\`${value}\``)
        expect(descriptionOf(op, shown)).not.toContain(`\`${value}\``)
      }
    }
  })

  it.each(EACH)('%s keeps a value behind a feature flag out of its shared description, so an office without the flag never reads it', (_name, op) => {
    const featureOf = (value: string) => routesOfValue(op, value).find((route) => route.feature)?.feature
    const values = Object.keys(op.variants)
    const features = new Set(values.map(featureOf))
    if (features.size === 1) return
    for (const value of values.filter((candidate) => featureOf(candidate) !== undefined)) {
      expect(op.summary, value).not.toContain(`\`${value}\``)
      expect(op.description, value).not.toContain(`\`${value}\``)
      for (const other of values.filter((candidate) => featureOf(candidate) !== featureOf(value))) {
        expect(op.valueText?.[other] ?? '', `${other} names ${value}`).not.toContain(`\`${value}\``)
      }
    }
  })

  it.each(EACH)('%s asks for its value when the default is withheld from the caller', (_name, op) => {
    for (const caller of ['person', 'turn'] as const) {
      const values = Object.keys(op.variants).filter((value) => seen(op, value, caller))
      if (values.length === 0 || !op.defaultValue || values.includes(op.defaultValue)) continue
      const outline = outlineSchemaOf(op, values) as { properties: Record<string, { description: string }>; required?: string[] }
      expect(outline.properties[op.discriminator]?.description).not.toContain(`Default ${op.defaultValue}`)
      expect(outline.required).toContain(op.discriminator)
    }
  })
})

describe('a merged operation in search', () => {
  const hits = (principal: AgentPrincipal, query: string, domain?: string) =>
    (searchOperations({ principal }, { query, limit: 50, ...(domain ? { domain } : {}) }).structuredContent as {
      operations: { name: string; destructive: boolean; destructiveWhen?: string }[]
    }).operations

  it('is found under the domain of any value it can run, not only its own', () => {
    expect(hits(external, 'empty the bin', 'folders').map((hit) => hit.name)).toContain('file-run-start')
  })

  it('says which values are destructive when only some are', () => {
    const start = hits(external, 'move copy bin documents').find((hit) => hit.name === 'file-run-start')
    expect(start).toMatchObject({ destructive: true, destructiveWhen: 'kind: bin, bin-entries' })
    const list = hits(external, 'list folders').find((hit) => hit.name === 'folder-list')
    expect(list?.destructiveWhen).toBeUndefined()
  })

  it('lets the in-product agent find a value withheld from external agents by that value’s own words', () => {
    expect(visibleVariants(inProduct, MERGED_OPERATIONS.find((op) => op.name === 'project-list')!)).toContain('other-projects')
    expect(hits(inProduct, 'reference projects').slice(0, 3).map((hit) => hit.name)).toContain('project-list')
  })
})

describe('a merged operation in describe-operation', () => {
  const described = (op: MergedOperation) =>
    describeOperation({ principal: external }, { name: op.name }).structuredContent as
      | { variants?: Record<string, string>; destructiveWhen?: string; annotations: { destructiveHint: boolean } }
      | undefined

  it('says which values are destructive when only some are, as search does', () => {
    expect(described(fileRunStart)).toMatchObject({ destructiveWhen: 'kind: bin, bin-entries', annotations: { destructiveHint: true } })
    expect(described(folderList)?.destructiveWhen).toBeUndefined()
  })

  it.each(EACH)('%s marks exactly its destructive values in its value lines, and names them in destructiveWhen', (_name, op) => {
    const shown = described(op)
    if (!shown?.variants) return
    const values = visibleVariants(external, op)
    for (const value of values) {
      expect(shown.variants[value]?.includes('(destructive)'), `${op.discriminator}: ${value}`).toBe(
        isDestructiveVariant((op.variants as Readonly<Record<string, VariantRoutes>>)[value]!),
      )
    }
    expect(shown.destructiveWhen).toBe(destructiveWhen(op, values))
  })
})

describe('a refusal names the next call the caller has', () => {
  it('says what the variant acts on, and points at describe-operation for its input', () => {
    const refused = routeCall(fileRunGet, asInput({ kind: 'move', shelf: 'office_shelf', params: { runId: 'r1' } }))
    expect(refused).toEqual({ refusal: expect.stringContaining('file-run-get with kind move takes no shelf: leave it out; it names what it acts on by params.runId.') })
    expect(refused).toEqual({ refusal: expect.stringContaining('describe-operation with { name: "file-run-get", variant: "move" }') })
  })

  it('says the bin-entries kind stays bin-entries, never the run’s own restore or purge', () => {
    expect(fileRunGet.description).toContain('`kind` is `bin-entries` either way, never the run’s own restore or purge')
  })
})
