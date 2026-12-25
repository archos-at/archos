import type { OperationInput } from './dispatch'
import { type Field, type Fields, fieldsOf } from './input-fields'
import { isRecord } from './json-record'
import type { AgentOperation, FlatNames } from './operation'

export const SLOTS = ['params', 'query', 'body'] as const

export type Slot = (typeof SLOTS)[number]

export const TOP_WORDS = ['ifMatch', 'idempotencyKey'] as const

export interface FlatField extends Field {
  readonly slot: Slot
  readonly key: string
}

export interface FlatFields {
  readonly known: ReadonlyMap<string, FlatField>
  readonly open: boolean
}

type Given = Readonly<Record<string, unknown>>

export const PROJECT_ID = 'projectId'

const ON_A_PROJECT = /^\/api\/projects\/\[id\](?:\/|$)/

type Named = Pick<AgentOperation, 'flatNames' | 'path'>

export function flatNamesOf(op: Named): FlatNames {
  return { ...(ON_A_PROJECT.test(op.path) ? { 'params.id': PROJECT_ID } : {}), ...op.flatNames }
}

export function flatNameOf(op: Named, slot: Slot, key: string): string {
  return flatNamesOf(op)[`${slot}.${key}`] ?? key
}

export function slotFieldsOf(op: AgentOperation, slot: Slot, value?: unknown): Fields | null {
  const schema = op[slot]
  return schema ? fieldsOf(schema, value) : null
}

export function flatFieldsOf(op: AgentOperation, input: OperationInput = {}): FlatFields {
  const known = new Map<string, FlatField>()
  let open = false
  for (const slot of SLOTS) {
    const fields = slotFieldsOf(op, slot, input[slot])
    if (!fields) continue
    open ||= fields.open
    for (const [key, field] of fields.known) known.set(flatNameOf(op, slot, key), { ...field, slot, key })
  }
  return { known, open }
}

export function withStrayField(op: AgentOperation, input: OperationInput, name: string, value: unknown): OperationInput {
  const slot = straySlot(op)
  const held = input[slot]
  return { ...input, [slot]: { ...(isRecord(held) ? held : {}), [name]: value } }
}

export type Placed = { readonly input: OperationInput } | { readonly twice: string }

const isSlot = (key: string): key is Slot => (SLOTS as readonly string[]).includes(key)

const isTopWord = (key: string): boolean => (TOP_WORDS as readonly string[]).includes(key)

function holdsSlot(op: AgentOperation, fields: FlatFields, key: string, value: unknown): key is Slot {
  if (!isSlot(key)) return false
  if (!isRecord(value) && !(key === 'body' && Array.isArray(value))) return false
  return op[key] !== undefined || !fields.known.has(key)
}

export function straySlot(op: AgentOperation): Slot {
  return op.body || op.rewriteInput ? 'body' : 'query'
}

function fieldNamed(fields: FlatFields, name: string): FlatField | undefined {
  return fields.known.get(name) ?? [...fields.known.values()].find(({ key }) => key === name)
}

export function placeFields(op: AgentOperation, given: Given): Placed {
  const fields = flatFieldsOf(op)
  const slots: Partial<Record<Slot, unknown>> = {}
  const flat: [string, unknown][] = []
  const top: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(given)) {
    if (value === undefined) continue
    if (holdsSlot(op, fields, key, value)) slots[key] = isRecord(value) ? { ...value } : value
    else if (isTopWord(key) && !fields.known.has(key)) top[key] = value
    else flat.push([key, value])
  }
  for (const [name, value] of flat) {
    const { slot, key } = fieldNamed(fields, name) ?? { slot: straySlot(op), key: name }
    const held = slots[slot] ?? {}
    if (!isRecord(held) || (held[key] !== undefined && JSON.stringify(held[key]) !== JSON.stringify(value))) return { twice: name }
    slots[slot] = { ...held, [key]: value }
  }
  return { input: { ...slots, ...top } as OperationInput }
}

export function laidFlat(op: AgentOperation, input: OperationInput): Record<string, unknown> | null {
  const flat: Record<string, unknown> = {}
  const put = (name: string, value: unknown): boolean => {
    if (value === undefined) return true
    if (flat[name] !== undefined) return JSON.stringify(flat[name]) === JSON.stringify(value)
    flat[name] = value
    return true
  }
  for (const slot of SLOTS) {
    const held = input[slot]
    if (held === undefined) continue
    if (!isRecord(held)) {
      if (!put(slot, held)) return null
      continue
    }
    const own = slotFieldsOf(op, slot)
    for (const [key, value] of Object.entries(held)) {
      if (!put(own?.known.has(key) ? flatNameOf(op, slot, key) : key, value)) return null
    }
  }
  return put('ifMatch', input.ifMatch) && put('idempotencyKey', input.idempotencyKey) ? flat : null
}
