import 'server-only'

import { z } from 'zod'
import { type JsonSchemaNode, toJsonSchema } from '@/lib/api/zod-json-schema'
import { IDEMPOTENCY_KEY_SCHEMA } from './door-idempotency'
import {
  type AgentOperation,
  type DoorOperation,
  type MergedOperation,
  OFFICE_SHELF,
  type VariantRoutes,
  annotationsOf,
  isMerged,
  isShelfRoutes,
} from './operation'

export const IF_MATCH_MAX_LENGTH = 256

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

export function inputSchemaOf(op: AgentOperation): JsonSchemaNode
export function inputSchemaOf(op: DoorOperation, shown: readonly string[]): JsonSchemaNode
export function inputSchemaOf(op: DoorOperation, shown: readonly string[] = []): JsonSchemaNode {
  if (!isMerged(op)) return cachedSchema(op.name, () => schemaOf(op))
  return cachedSchema(`${op.name}(${shown.join(',')})`, () => withSlotBranches(op, shown, outlineSchemaOf(op, shown)))
}

function withSlotBranches(op: MergedOperation, shown: readonly string[], outline: JsonSchemaNode): JsonSchemaNode {
  const properties = { ...(outline.properties as Record<string, JsonSchemaNode>) }
  for (const slot of ['params', 'query', 'body'] as const) {
    if (!properties[slot]) continue
    const branches = shown.flatMap((value) => {
      const node = (variantSchemaOf(op, value).properties as Record<string, JsonSchemaNode>)[slot]
      return node ? [{ ...node, description: `With ${op.discriminator} ${value}.${node.description ? ` ${String(node.description)}` : ''}` }] : []
    })
    properties[slot] = { description: properties[slot].description, anyOf: branches }
  }
  return { ...outline, properties }
}

const SHELF_MEANING = `a project id, from project-list, or "${OFFICE_SHELF}" for the office shelf`

const SHELF_SCHEMA = { type: 'string', minLength: 1, description: `Which shelf: ${SHELF_MEANING}.` } as const

const isOnShelf = (op: MergedOperation, value: string): boolean => isShelfRoutes(op.variants[value] as VariantRoutes)

function shelfSchema(op: MergedOperation, values: readonly string[]): JsonSchemaNode | undefined {
  const onShelf = values.filter((value) => isOnShelf(op, value))
  if (onShelf.length === 0) return undefined
  if (onShelf.length === values.length) return SHELF_SCHEMA
  return { ...SHELF_SCHEMA, description: `Which shelf, with ${op.discriminator} ${onShelf.join(' or ')} only: ${SHELF_MEANING}.` }
}

function discriminatorSchema(op: MergedOperation, values: readonly string[]): JsonSchemaNode {
  const lines = values.map((value) => `${value}: ${(op.variants[value] as VariantRoutes).summary}`).join('; ')
  const defaulted = op.defaultValue ? ` Default ${op.defaultValue}.` : ''
  return { type: 'string', enum: [...values], description: `${lines}.${defaulted}` }
}

export function outlineSchemaOf(op: MergedOperation, values: readonly string[]): JsonSchemaNode {
  const routes = values.map((value) => {
    const variant = op.variants[value] as VariantRoutes
    return isShelfRoutes(variant) ? variant.project : variant
  })
  const slots = (['params', 'query', 'body'] as const).filter((slot) => routes.some((route) => route[slot]))
  const shelf = shelfSchema(op, values)
  const properties: Record<string, JsonSchemaNode> = {
    [op.discriminator]: discriminatorSchema(op, values),
    ...(shelf ? { shelf } : {}),
    ...Object.fromEntries(
      slots.map((slot) => [slot, { description: `The ${slot} of the chosen ${op.discriminator}; describe-operation with variant shows it.` }]),
    ),
  }
  if (routes.some((route) => route.ifMatchHeader)) properties.ifMatch = IF_MATCH_SCHEMA
  if (!annotationsOf(op).readOnlyHint) properties.idempotencyKey = IDEMPOTENCY_KEY_SCHEMA
  const required = [...(op.defaultValue ? [] : [op.discriminator]), ...(shelf === SHELF_SCHEMA ? ['shelf'] : [])]
  return { type: 'object', properties, ...(required.length > 0 ? { required } : {}), additionalProperties: false }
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
  const { examples: _examples, required: _required, ...rest } = schema
  return { ...rest, properties, ...(required.length > 0 ? { required } : {}) }
}

export function variantSchemaOf(op: MergedOperation, value: string): JsonSchemaNode {
  return cachedSchema(`${op.name}#${value}`, () => {
    const routes = op.variants[value] as VariantRoutes
    const onShelf = isShelfRoutes(routes)
    const route = onShelf ? routes.project : routes
    const base = onShelf ? withoutShelfId(schemaOf(route)) : schemaOf(route)
    const properties: Record<string, JsonSchemaNode> = {
      [op.discriminator]: { type: 'string', const: value, description: routes.summary },
      ...(onShelf ? { shelf: SHELF_SCHEMA } : {}),
      ...(base.properties as Record<string, JsonSchemaNode>),
    }
    const required = [
      ...(value === op.defaultValue ? [] : [op.discriminator]),
      ...(onShelf ? ['shelf'] : []),
      ...((base.required as string[] | undefined) ?? []),
    ]
    return { ...base, properties, required }
  })
}

export function agentInputSchemaOf(op: AgentOperation): JsonSchemaNode {
  return op.agentBody ? schemaOf({ ...op, body: op.agentBody }) : inputSchemaOf(op)
}

function schemaOf(op: AgentOperation): JsonSchemaNode {
  const properties: Record<string, JsonSchemaNode> = {}
  const required: string[] = []
  for (const key of ['params', 'query', 'body'] as const) {
    const schema = op[key]
    if (!schema) continue
    const { node, required: isRequired } = part(schema)
    properties[key] = node
    if (isRequired) required.push(key)
  }
  if (op.ifMatchHeader) properties.ifMatch = IF_MATCH_SCHEMA
  if (!annotationsOf(op).readOnlyHint) properties.idempotencyKey = IDEMPOTENCY_KEY_SCHEMA
  const schema: JsonSchemaNode = { type: 'object', properties, additionalProperties: false }
  if (required.length > 0) schema.required = required
  if (op.examples && op.examples.length > 0) schema.examples = op.examples as unknown as JsonSchemaNode
  return schema
}
