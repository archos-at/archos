import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { SLOTS, type Slot } from './flat-input'
import { isObject } from './input-fields'
import { flatWords } from './input-words'
import type { FlatNames } from './operation'

type Properties = Record<string, JsonSchemaNode>

const propertiesOf = (node: JsonSchemaNode): Properties => (node.properties ?? {}) as Properties

const requiredOf = (node: JsonSchemaNode): readonly string[] => (node.required as string[] | undefined) ?? []

const branchesOf = (node: JsonSchemaNode): readonly JsonSchemaNode[] => ((node.anyOf ?? node.oneOf ?? []) as JsonSchemaNode[])

const fixedValues = (node: JsonSchemaNode): readonly unknown[] | null =>
  node.const !== undefined ? [node.const] : Array.isArray(node.enum) ? (node.enum as unknown[]) : null

function eitherOf(nodes: readonly JsonSchemaNode[]): JsonSchemaNode {
  const distinct = [...new Map(nodes.map((node) => [JSON.stringify(node), node])).values()]
  if (distinct.length === 1) return distinct[0] as JsonSchemaNode
  const values = distinct.map(fixedValues)
  if (values.every((held) => held !== null)) {
    return { type: 'string', enum: [...new Set(values.flat())] } as JsonSchemaNode
  }
  return { anyOf: distinct } as JsonSchemaNode
}

function ownWay(branch: JsonSchemaNode): JsonSchemaNode {
  const fixed = Object.entries(propertiesOf(branch)).flatMap(([name, node]) => (node.const === undefined ? [] : [[name, { const: node.const }]]))
  return {
    ...(fixed.length > 0 ? { properties: Object.fromEntries(fixed) as Properties } : {}),
    ...(requiredOf(branch).length > 0 ? { required: [...requiredOf(branch)] } : {}),
  } as JsonSchemaNode
}

function ofBranches(branches: readonly JsonSchemaNode[]): JsonSchemaNode {
  const objects = branches.filter((branch) => isObject(branch.properties))
  const lists = branches.filter((branch) => branch.type === 'array')
  const names = [...new Set(objects.flatMap((branch) => Object.keys(propertiesOf(branch))))]
  const properties = Object.fromEntries(
    names.map((name) => [name, eitherOf(objects.flatMap((branch): JsonSchemaNode[] => (propertiesOf(branch)[name] ? [propertiesOf(branch)[name] as JsonSchemaNode] : [])))]),
  )
  const everywhere = lists.length > 0 ? [] : names.filter((name) => objects.every((branch) => requiredOf(branch).includes(name)))
  const ways = [...objects.map(ownWay), ...lists.map(() => ({ required: ['body'] }) as JsonSchemaNode)]
  return {
    properties: { ...properties, ...(lists.length > 0 ? { body: eitherOf(lists) } : {}) },
    ...(everywhere.length > 0 ? { required: everywhere } : {}),
    ...(ways.length > 1 ? { oneOf: ways } : {}),
  } as JsonSchemaNode
}

function fieldsIn(node: JsonSchemaNode): JsonSchemaNode {
  return branchesOf(node).length > 0 ? ofBranches(branchesOf(node)) : node
}

function renamed(node: JsonSchemaNode, slot: Slot, names: FlatNames): JsonSchemaNode {
  const flat = (name: string): string => names[`${slot}.${name}`] ?? name
  const ways = node.oneOf as JsonSchemaNode[] | undefined
  return {
    ...node,
    properties: Object.fromEntries(Object.entries(propertiesOf(node)).map(([name, held]) => [flat(name), held])),
    ...(requiredOf(node).length > 0 ? { required: requiredOf(node).map(flat) } : {}),
    ...(ways ? { oneOf: ways.map((way) => renamedWay(way, flat)) } : {}),
  } as JsonSchemaNode
}

function renamedWay(way: JsonSchemaNode, flat: (name: string) => string): JsonSchemaNode {
  return {
    ...(way.properties ? { properties: Object.fromEntries(Object.entries(propertiesOf(way)).map(([name, held]) => [flat(name), held])) } : {}),
    ...(requiredOf(way).length > 0 ? { required: requiredOf(way).map(flat) } : {}),
  } as JsonSchemaNode
}

function flatExample(example: unknown, names: FlatNames): unknown {
  if (!isObject(example)) return example
  return Object.fromEntries(
    Object.entries(example).flatMap(([key, value]): [string, unknown][] => {
      const slot = SLOTS.find((name) => name === key)
      if (!slot || !isObject(value)) return [[key, value]]
      return Object.entries(value).map(([name, held]) => [names[`${slot}.${name}`] ?? name, held])
    }),
  )
}

function inFlatWords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inFlatWords)
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => [key, key === 'description' && typeof held === 'string' ? flatWords(held) : inFlatWords(held)]),
  )
}

export function flatSchema(nested: JsonSchemaNode, names: FlatNames = {}): JsonSchemaNode {
  const properties: Properties = {}
  const required: string[] = []
  const ways: JsonSchemaNode[] = []
  const needed = new Set(requiredOf(nested))
  let others: unknown = false
  for (const [key, node] of Object.entries(propertiesOf(nested))) {
    const slot = SLOTS.find((name) => name === key)
    if (!slot) {
      properties[key] = node
      if (needed.has(key)) required.push(key)
      continue
    }
    const fields = renamed(fieldsIn(node), slot, names)
    Object.assign(properties, fields.properties)
    if (needed.has(key)) required.push(...requiredOf(fields))
    if (Array.isArray(fields.oneOf)) ways.push(...(fields.oneOf as JsonSchemaNode[]))
    if (isObject(node.additionalProperties) || (slot === 'body' && !isObject(fields.properties))) others = node.additionalProperties ?? true
  }
  const examples = nested.examples as unknown[] | undefined
  return inFlatWords({
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    ...(ways.length > 0 ? { oneOf: ways } : {}),
    additionalProperties: others,
    ...(examples ? { examples: examples.map((example) => flatExample(example, names)) } : {}),
  }) as JsonSchemaNode
}
