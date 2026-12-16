/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { toJsonSchema } from '@/lib/api/zod-json-schema'
import { AGENT_OPERATIONS, DOOR_OPERATIONS } from './catalog'
import { MERGED_OPERATIONS } from './catalog'
import { inputSchemaOf } from './discovery-input-schema'
import { type AgentOperation, OFFICE_SHELF, PERSONAL_SHELF, isMerged, variantRoutesOf } from './operation'
import { SHELF_WORD, shelfWordOfSearch } from './shelf-word'
import { routeCall } from './variants'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

type Node = { properties?: Record<string, Node & { enum?: string[] }> }

function selectorFieldsOf(op: AgentOperation): ('query' | 'body' | 'fields')[] {
  const found: ('query' | 'body' | 'fields')[] = []
  const has = (node: Node | undefined) => {
    const scope = node?.properties?.scope?.enum
    return Boolean(scope?.includes(OFFICE_SHELF) && !scope.includes('session') && node?.properties?.projectId)
  }
  try {
    if (op.query && has(toJsonSchema(op.query) as Node)) found.push('query')
    if (op.body) {
      const body = toJsonSchema(op.body) as Node
      if (has(body)) found.push('body')
      if (has(body.properties?.fields)) found.push('fields')
    }
  } catch {
    return found
  }
  return found
}

const SELECTOR_ROUTES = AGENT_OPERATIONS.filter((op) => selectorFieldsOf(op).length > 0)

const asInput = (input: Record<string, unknown>): Parameters<typeof routeCall>[1] => input

function routed(op: Parameters<typeof routeCall>[0], input: Record<string, unknown>) {
  const call = routeCall(op, asInput(input))
  if ('refusal' in call) throw new Error(call.refusal)
  return { name: call.op.name, input: call.input, variant: call.variant }
}

describe('one word for the shelf: every operation that targets one takes `shelf`', () => {
  it('declares shelfSelector on every route that has a scope and projectId selector, and only those', () => {
    expect(SELECTOR_ROUTES.filter((op) => !op.shelfSelector).map((op) => op.name)).toEqual([])
    expect(AGENT_OPERATIONS.filter((op) => op.shelfSelector && !SELECTOR_ROUTES.includes(op)).map((op) => op.name)).toEqual([])
  })

  it('names the slot the selector really sits in', () => {
    for (const op of SELECTOR_ROUTES) expect(selectorFieldsOf(op), op.name).toContain(op.shelfSelector?.in)
  })

  it.each(SELECTOR_ROUTES.map((op) => [op.name, op] as const))('%s shows shelf and no scope or projectId in its input', (_name, op) => {
    const schema = inputSchemaOf(op) as Node & { required?: string[] }
    expect(schema.properties?.[SHELF_WORD]).toMatchObject({ type: 'string', description: expect.stringContaining(OFFICE_SHELF) })
    expect(JSON.stringify(schema.properties?.[SHELF_WORD])).toContain(PERSONAL_SHELF)
    expect(JSON.stringify(schema.properties?.[SHELF_WORD])).toContain('project-list')
    expect(selectorFieldsOf({ ...op, query: undefined, body: undefined })).toEqual([])
    const slot = op.shelfSelector?.in === 'query' ? schema.properties?.query : schema.properties?.body
    const named = op.shelfSelector?.in === 'fields' ? slot?.properties?.fields : slot
    expect(named?.properties?.scope).toBeUndefined()
    expect(named?.properties?.projectId).toBeUndefined()
  })

  it('describes no selector route in words that name scope or projectId as the way to pick a shelf', () => {
    for (const op of SELECTOR_ROUTES) {
      expect(op.description, op.name).not.toMatch(/`query\.scope`|`scope: |`scope`|`projectId`|`query\.projectId`|`body\.fields\.projectId`/)
    }
  })
})

describe('the old form and `shelf` reach the same route with the same input', () => {
  const documentList = MERGED_OPERATIONS.find((op) => op.name === 'document-list')!
  const documentFind = MERGED_OPERATIONS.find((op) => op.name === 'document-find')!
  const documentUpload = MERGED_OPERATIONS.find((op) => op.name === 'document-upload')!
  const file = { name: 'a.txt', mimeType: 'text/plain', contentBase64: 'YQ==' }

  it.each([
    ['a project', PROJECT, { projectId: PROJECT }],
    ['the office shelf', OFFICE_SHELF, { scope: OFFICE_SHELF }],
    ['the caller’s own shelf', PERSONAL_SHELF, { scope: PERSONAL_SHELF }],
  ])('document-list: %s', (_what, shelf, old) => {
    for (const view of ['documents', 'summary']) {
      expect(routed(documentList, { view, shelf, query: { q: 'a' } }), view).toEqual(routed(documentList, { view, query: { ...old, q: 'a' } }))
    }
  })

  it.each([
    ['a project', PROJECT, { projectId: PROJECT }],
    ['the office shelf', OFFICE_SHELF, { scope: OFFICE_SHELF }],
  ])('document-find: %s', (_what, shelf, old) => {
    const body = { names: ['a.pdf'] }
    for (const mode of ['name', 'name-match']) {
      expect(routed(documentFind, { mode, shelf, body }), mode).toEqual(routed(documentFind, { mode, body: { ...body, ...old } }))
    }
  })

  it.each([
    ['a project', PROJECT, { projectId: PROJECT }],
    ['the office shelf', OFFICE_SHELF, { scope: OFFICE_SHELF }],
  ])('document-upload: %s', (_what, shelf, old) => {
    expect(routed(documentUpload, { shelf, body: { files: [file] } })).toEqual(
      routed(documentUpload, { body: { files: [file], fields: old } }),
    )
  })

  it('keeps the old form answering and refuses two different shelves in one call', () => {
    const call = routeCall(documentList, asInput({ shelf: OFFICE_SHELF, query: { projectId: PROJECT } }))
    expect(call).toEqual({ refusal: expect.stringContaining('name the shelf once') })
  })
})

describe('a missing or wrong shelf gets one refusal text everywhere', () => {
  const refusals = new Set<string>()
  const merged = DOOR_OPERATIONS.filter(isMerged)
  const cases = merged.flatMap((op) =>
    Object.keys(op.variants).flatMap((variant) => {
      const routes = variantRoutesOf({ ...op, variants: { [variant]: op.variants[variant]! } })
      return routes.some((route) => route.shelfSelector?.required) ? [[op, variant] as const] : []
    }),
  )

  it('covers document-list, document-find and document-upload', () => {
    expect(new Set(cases.map(([op]) => op.name))).toEqual(expect.objectContaining(new Set(['document-list', 'document-find', 'document-upload'])))
  })

  it.each(cases.map(([op, variant]) => [`${op.name} ${variant}`, op, variant] as const))('%s', (_name, op, variant) => {
    for (const given of [undefined, '', 'office']) {
      const call = routeCall(op, asInput({ [op.discriminator]: variant, ...(given === undefined ? {} : { shelf: given }) }))
      expect(call).toEqual({ refusal: expect.stringContaining('project-list') })
      const text = (call as { refusal: string }).refusal
      expect(text).toContain(OFFICE_SHELF)
      expect(text).toContain(PERSONAL_SHELF)
      refusals.add(text.slice(text.indexOf(' shelf: ')))
    }
    expect([...refusals]).toHaveLength(1)
  })
})

describe('knowledge-search takes the same shelf word', () => {
  it('turns a project id into the project shelf with that project', () => {
    expect(shelfWordOfSearch({ query: 'q', shelf: PROJECT })).toEqual({ args: { query: 'q', shelf: 'project', projectId: PROJECT } })
  })

  it.each([OFFICE_SHELF, PERSONAL_SHELF, 'base', 'office', 'project'])('leaves %s as it is', (shelf) => {
    expect(shelfWordOfSearch({ query: 'q', shelf })).toEqual({ args: { query: 'q', shelf } })
  })

  it('refuses a project id and a different projectId in one call', () => {
    expect(shelfWordOfSearch({ shelf: PROJECT, projectId: 'other' })).toEqual({ refusal: expect.stringContaining('name the shelf once') })
  })

})

describe('knowledge-search describes the shelf word', () => {
  it('names the choices in its input and says nothing of the old words', async () => {
    const { findBackendOperation } = await import('./backend-operations')
    const op = findBackendOperation('knowledge-search')!
    const shelf = (op.inputSchema.properties as Record<string, { description: string }>).shelf
    expect(shelf.description).toContain(OFFICE_SHELF)
    expect(shelf.description).toContain(PERSONAL_SHELF)
    expect(shelf.description).toContain('project-list')
    expect(op.description).not.toMatch(/`shelf` \(`project`, `office`/)
  })
})
