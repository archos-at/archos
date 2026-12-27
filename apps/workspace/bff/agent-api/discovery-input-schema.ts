import 'server-only'

import { z } from 'zod'
import { type JsonSchemaNode, toJsonSchema } from '@/lib/api/zod-json-schema'
import { IDEMPOTENCY_KEY_SCHEMA } from './door-idempotency'
import { flatNamesOf } from './flat-input'
import { flatSchema } from './flat-schema'
import { IF_MATCH_MAX_LENGTH } from './input-faults'
import { isRecord } from './json-record'
import {
  type AgentOperation,
  type MergedOperation,
  OFFICE_SHELF,
  type OperationExample,
  type ShelfKind,
  type ShelfSelector,
  type VariantRoutes,
  annotationsOf,
  isShelfRoutes,
  shelvesOf,
} from './operation'
import { SHELF_WORD, oldShelfOf, shelfChoices } from './shelf-word'

const IF_MATCH_SCHEMA = {
  type: 'string',
  minLength: 1,
  maxLength: IF_MATCH_MAX_LENGTH,
  description: 'Sent as If-Match: the version you read. A write over a newer one is refused (409); read again, then retry.',
} as const

const schemaCache = new Map<string, JsonSchemaNode>()

function part(schema: Parameters<typeof toJsonSchema>[0]): { node: JsonSchemaNode; required: boolean } {
  try {
    return { node: toJsonSchema(schema), required: !z.safeParse(schema, {}).success }
  } catch {
    return { node: { description: 'Shape not describable here; the route validates it.' }, required: false }
  }
}

function cachedSchema(key: string, build: () => JsonSchemaNode): JsonSchemaNode {
  const cached = schemaCache.get(key)
  if (cached) return cached
  const schema = build()
  schemaCache.set(key, schema)
  return schema
}

export function inputSchemaOf(op: AgentOperation): JsonSchemaNode {
  return cachedSchema(op.name, () => schemaOf(op))
}

const shelfMeaning = (personal: boolean): string => shelfChoices(personal)

const shelfSchemaOf = (personal: boolean): JsonSchemaNode =>
  ({ type: 'string', minLength: 1, description: `Which shelf: ${shelfMeaning(personal)}.` })

interface ShelfRoute {
  readonly required: boolean
  readonly personal: boolean
}

const shelfRouteOf = (routes: VariantRoutes): ShelfRoute | undefined => {
  if (isShelfRoutes(routes)) return { required: true, personal: routes.personal !== undefined }
  return routes.shelfSelector ? { required: routes.shelfSelector.required, personal: true } : undefined
}

const shelfRouteAt = (op: MergedOperation, value: string): ShelfRoute | undefined =>
  shelfRouteOf(op.variants[value] as VariantRoutes)

function shelfSchema(op: MergedOperation, values: readonly string[]): { node: JsonSchemaNode; required: boolean } | undefined {
  const onShelf = values.filter((value) => shelfRouteAt(op, value))
  if (onShelf.length === 0) return undefined
  const personal = onShelf.every((value) => shelfRouteAt(op, value)?.personal !== false)
  const required = onShelf.length === values.length && onShelf.every((value) => shelfRouteAt(op, value)?.required === true)
  if (onShelf.length === values.length) return { node: shelfSchemaOf(personal), required }
  const description = `Which shelf, with ${op.discriminator} ${onShelf.join(' or ')} only: ${shelfMeaning(personal)}.`
  return { node: { ...shelfSchemaOf(personal), description }, required: false }
}

const ON_SHELF: Readonly<Record<ShelfKind, string>> = {
  project: 'On a project',
  office: 'On the office shelf',
  personal: 'On the caller’s own shelf',
}

export function routeDescription(routes: VariantRoutes): string {
  if (!isShelfRoutes(routes)) return routes.description
  const shelves = shelvesOf(routes)
  if (shelves.every(([, route]) => route.description === routes.project.description)) return routes.project.description
  return shelves.map(([shelf, route]) => `${ON_SHELF[shelf]}: ${route.description}`).join(' ')
}

function defaultShown(op: MergedOperation, values: readonly string[]): boolean {
  return op.defaultValue !== null && op.defaultValue !== undefined && values.includes(op.defaultValue)
}

function discriminatorSchema(op: MergedOperation, values: readonly string[]): JsonSchemaNode {
  return { type: 'string', enum: [...values], ...(defaultShown(op, values) ? { default: op.defaultValue } : {}) }
}

const fieldsGuide = (op: MergedOperation): string =>
  `The other fields depend on the ${op.discriminator} and stand beside it; describe-operation with variant shows them.`

export function outlineSchemaOf(op: MergedOperation, values: readonly string[]): JsonSchemaNode {
  const routes = values.map((value) => {
    const variant = op.variants[value] as VariantRoutes
    return isShelfRoutes(variant) ? variant.project : variant
  })
  const shelf = shelfSchema(op, values)
  const properties: Record<string, JsonSchemaNode> = {
    [op.discriminator]: discriminatorSchema(op, values),
    ...(shelf ? { shelf: shelf.node } : {}),
  }
  if (routes.some((route) => route.ifMatchHeader)) properties.ifMatch = IF_MATCH_SCHEMA
  if (!annotationsOf(op).readOnlyHint) properties.idempotencyKey = IDEMPOTENCY_KEY_SCHEMA
  const required = [...(defaultShown(op, values) ? [] : [op.discriminator]), ...(shelf?.required ? ['shelf'] : [])]
  return { type: 'object', description: fieldsGuide(op), properties, ...(required.length > 0 ? { required } : {}) }
}

function withoutShelfId(schema: JsonSchemaNode): JsonSchemaNode {
  const properties = { ...(schema.properties as Record<string, JsonSchemaNode>) }
  const required = ((schema.required as string[] | undefined) ?? []).filter((name) => name !== 'params')
  const params = properties.params
  if (params) {
    const fields = { ...(params.properties as Record<string, JsonSchemaNode>) }
    delete fields.id
    const needed = ((params.required as string[] | undefined) ?? []).filter((name) => name !== 'id')
    if (Object.keys(fields).length === 0) delete properties.params
    else {
      properties.params = { ...params, properties: fields, ...(needed.length > 0 ? { required: needed } : {}) }
      if (needed.length === 0) delete (properties.params as Record<string, unknown>).required
      else required.push('params')
    }
  }
  const { required: _required, ...rest } = schema
  return { ...rest, properties, ...(required.length > 0 ? { required } : {}) }
}

function withShelfNamed(example: OperationExample, where: ShelfSelector['in']): OperationExample & { shelf?: string } {
  const shelf = oldShelfOf(example, where)
  const slot = where === 'query' ? 'query' : 'body'
  const sent = example[slot]
  if (shelf === undefined || !isRecord(sent)) return example
  const bare = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).filter(([name]) => !(OLD_SHELF_FIELDS as readonly string[]).includes(name)))
  const fields = where === 'fields' && isRecord(sent.fields) ? bare(sent.fields) : null
  const { fields: _fields, ...others } = sent
  return { shelf, ...example, [slot]: fields ? { ...others, ...(Object.keys(fields).length > 0 ? { fields } : {}) } : bare(sent) }
}

function variantExample(op: MergedOperation, value: string, example: OperationExample, onShelf: boolean): Record<string, unknown> {
  const { params, ...rest } = example
  const { id, ...others } = params ?? {}
  const kept = onShelf ? others : (params ?? {})
  return {
    [op.discriminator]: value,
    ...(onShelf ? { shelf: id ?? OFFICE_SHELF } : {}),
    ...(Object.keys(kept).length > 0 ? { params: kept } : {}),
    ...rest,
  }
}

export function variantSchemaOf(op: MergedOperation, value: string): JsonSchemaNode {
  return cachedSchema(`${op.name}#${value}`, () => {
    const routes = op.variants[value] as VariantRoutes
    const onShelf = isShelfRoutes(routes)
    const route = onShelf ? routes.project : routes
    const { examples: _examples, ...base } = onShelf ? withoutShelfId(schemaOf(route)) : schemaOf(route)
    const properties: Record<string, JsonSchemaNode> = {
      [op.discriminator]: { type: 'string', const: value, description: routes.summary },
      ...(onShelf ? { shelf: shelfSchemaOf(routes.personal !== undefined) } : {}),
      ...(base.properties as Record<string, JsonSchemaNode>),
    }
    const required = [
      ...(value === op.defaultValue ? [] : [op.discriminator]),
      ...(onShelf ? ['shelf'] : []),
      ...((base.required as string[] | undefined) ?? []),
    ]
    const examples = (route.examples ?? []).map((example) => variantExample(op, value, route.shelfSelector ? withShelfNamed(example, route.shelfSelector.in) : example, onShelf))
    return { ...base, properties, required, ...(examples.length > 0 ? { examples: examples as unknown as JsonSchemaNode } : {}) }
  })
}

export function flatInputSchemaOf(op: AgentOperation): JsonSchemaNode {
  return cachedSchema(`flat ${op.name}`, () => flatSchema(inputSchemaOf(op), flatNamesOf(op)))
}

export function flatVariantSchemaOf(op: MergedOperation, value: string): JsonSchemaNode {
  const routes = op.variants[value] as VariantRoutes
  const names = flatNamesOf(isShelfRoutes(routes) ? routes.project : routes)
  return cachedSchema(`flat ${op.name}#${value}`, () => flatSchema(variantSchemaOf(op, value), names))
}

const OLD_SHELF_FIELDS = ['scope', 'projectId'] as const

function withoutOldShelf(node: JsonSchemaNode): JsonSchemaNode {
  const properties = { ...(node.properties as Record<string, JsonSchemaNode> | undefined) }
  for (const field of OLD_SHELF_FIELDS) delete properties[field]
  const required = ((node.required as string[] | undefined) ?? []).filter((name) => !(OLD_SHELF_FIELDS as readonly string[]).includes(name))
  const { required: _required, ...rest } = node
  return { ...rest, properties, ...(required.length > 0 ? { required } : {}) }
}

function withoutOldShelfIn(node: JsonSchemaNode, where: 'query' | 'body' | 'fields'): JsonSchemaNode {
  if (where !== 'fields') return withoutOldShelf(node)
  const properties = { ...(node.properties as Record<string, JsonSchemaNode> | undefined) }
  if (properties.fields) properties.fields = withoutOldShelf(properties.fields)
  return { ...node, properties }
}

function schemaOf(op: AgentOperation): JsonSchemaNode {
  const properties: Record<string, JsonSchemaNode> = {}
  const required: string[] = []
  const selector = op.shelfSelector
  for (const key of ['params', 'query', 'body'] as const) {
    const schema = op[key]
    if (!schema) continue
    const { node, required: isRequired } = part(schema)
    const named = selector && (selector.in === 'query' ? key === 'query' : key === 'body')
    properties[key] = named ? withoutOldShelfIn(node, selector.in) : node
    if (isRequired) required.push(key)
  }
  if (selector) {
    properties[SHELF_WORD] = { type: 'string', minLength: 1, description: `Which shelf: ${shelfMeaning(true)}.` }
    if (selector.required) required.push(SHELF_WORD)
  }
  if (op.ifMatchHeader) properties.ifMatch = IF_MATCH_SCHEMA
  if (!annotationsOf(op).readOnlyHint) properties.idempotencyKey = IDEMPOTENCY_KEY_SCHEMA
  const schema: JsonSchemaNode = { type: 'object', properties, additionalProperties: false }
  if (required.length > 0) schema.required = required
  if (op.examples && op.examples.length > 0) schema.examples = op.examples as unknown as JsonSchemaNode
  return schema
}
