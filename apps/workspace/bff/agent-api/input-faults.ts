import { z } from 'zod'
import type { OperationInput } from './dispatch'
import { type Slot, SLOTS, flatFieldsOf, flatNameOf, slotFieldsOf } from './flat-input'
import { type Field, type Schema, accepts, elementOf, fieldsOf, recordValueOf, schemasAt } from './input-fields'
import { isRecord } from './json-record'
import { IDEMPOTENCY_KEY_PATTERN } from './door-idempotency'
import type { AgentOperation } from './operation'

export const IF_MATCH_MAX_LENGTH = 256

export type Path = readonly (string | number)[]

export interface Fault {
  readonly kind: 'unknown' | 'misplaced' | 'missing' | 'wrong'
  readonly path: Path
  readonly schemas: readonly Schema[]
  readonly value?: unknown
  readonly said?: string
  readonly slot: Slot
}

type Issue = z.core.$ZodIssue

type Found = Omit<Fault, 'slot'>

function valueAt(value: unknown, path: Path): unknown {
  return path.reduce<unknown>((held, step) => (typeof held === 'object' && held !== null ? (held as Record<PropertyKey, unknown>)[step] : undefined), value)
}

function closestBranch(branches: readonly (readonly Issue[])[]): readonly Issue[] {
  const read = branches.filter((issues) => !issues.some((issue) => issue.code === 'invalid_type' && issue.path.length === 0))
  return [...(read.length > 0 ? read : branches)].sort((a, b) => a.length - b.length)[0] ?? []
}

const OWN_WORDS: ReadonlySet<string> = new Set(['custom', 'not_multiple_of', 'invalid_key', 'invalid_element'])

function foundIn(schema: Schema, value: unknown, issue: Issue, before: Path): Found[] {
  const path: Path = [...before, ...(issue.path as Path)]
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((key) => ({ kind: 'unknown', path: [...path, key], schemas: [], value: valueAt(value, [...path, key]) }))
  }
  if (issue.code === 'invalid_union' && issue.errors.length > 0 && valueAt(value, path) !== undefined) {
    const inner = closestBranch(issue.errors)
    if (inner.length > 0) return inner.flatMap((one) => foundIn(schema, value, one, path))
  }
  const given = valueAt(value, path)
  const schemas = schemasAt(schema, path, value)
  if (given === undefined && path.length > 0 && issue.code !== 'custom') return [{ kind: 'missing', path, schemas }]
  return [{ kind: 'wrong', path, schemas, value: given, ...(OWN_WORDS.has(issue.code) ? { said: issue.message } : {}) }]
}

function unknownIn(schema: Schema, value: unknown, path: Path): Found[] {
  if (Array.isArray(value)) {
    const element = elementOf(schema)
    return element ? value.flatMap((item, index) => unknownIn(element, item, [...path, index])) : []
  }
  if (!isRecord(value)) return []
  const fields = fieldsOf(schema, value)
  if (!fields) return []
  const open = recordValueOf(schema)
  return Object.entries(value).flatMap(([key, held]): Found[] => {
    if (held === undefined) return []
    const field = fields.known.get(key)
    if (field) {
      const inner = field.schemas.find((candidate) => accepts(candidate, held)) ?? field.schemas[0]
      return inner ? unknownIn(inner, held, [...path, key]) : []
    }
    if (open) return unknownIn(open, held, [...path, key])
    return fields.open ? [] : [{ kind: 'unknown', path: [...path, key], schemas: [], value: held }]
  })
}

function strayFields(slot: Slot, value: unknown): Found[] {
  if (value === undefined) return []
  if (!isRecord(value)) return [{ kind: 'unknown', path: [slot], schemas: [], value }]
  return Object.entries(value).map(([key, held]) => ({ kind: 'unknown', path: [key], schemas: [], value: held }))
}

function slotFaults(op: AgentOperation, slot: Slot, value: unknown): Found[] {
  const schema = op[slot]
  if (!schema) return strayFields(slot, value)
  const given = value ?? {}
  const result = z.core.safeParse(schema, given)
  const refused = result.success ? [] : result.error.issues.flatMap((issue) => foundIn(schema, given, issue, []))
  return [...refused, ...unknownIn(schema, given, [])]
}

function inFlatWords(op: AgentOperation, slot: Slot, found: Found, input: OperationInput): Fault {
  const [first, ...rest] = found.path
  if (first === undefined) return { ...found, slot }
  if (typeof first === 'number') return { ...found, path: [slot, ...found.path], slot }
  const own = slotFieldsOf(op, slot)?.known.has(String(first)) === true
  const path = own ? [flatNameOf(op, slot, String(first)), ...rest] : found.path
  if (found.kind !== 'unknown' || own || rest.length > 0) return { ...found, path, slot }
  const field = flatFieldsOf(op).known.get(String(first))
  const free = field && (input[field.slot] as Record<string, unknown> | undefined)?.[field.key] === undefined
  return free ? { ...found, kind: 'misplaced', path, slot } : { ...found, path, slot }
}

export const IF_MATCH_FIELD: Field = { schemas: [z.string().min(1).max(IF_MATCH_MAX_LENGTH)], required: false }

const IDEMPOTENCY_KEY_FIELD: Field = { schemas: [z.string().regex(IDEMPOTENCY_KEY_PATTERN)], required: false }

function topWordFaults(op: AgentOperation, input: OperationInput): Fault[] {
  const wrong = (name: 'ifMatch' | 'idempotencyKey', { schemas }: Field): Fault[] =>
    input[name] === undefined || schemas.every((schema) => accepts(schema, input[name]))
      ? []
      : [{ kind: 'wrong', path: [name], schemas, value: input[name], slot: 'body' }]
  const ifMatch: Fault[] =
    input.ifMatch === undefined || op.ifMatchHeader
      ? wrong('ifMatch', IF_MATCH_FIELD)
      : [{ kind: 'unknown', path: ['ifMatch'], schemas: [], value: input.ifMatch, slot: 'body' }]
  return [...ifMatch, ...wrong('idempotencyKey', IDEMPOTENCY_KEY_FIELD)]
}

const misplacedLast = (a: Fault, b: Fault): number => Number(a.kind === 'misplaced') - Number(b.kind === 'misplaced')

export function faultsOf(op: AgentOperation, input: OperationInput): readonly Fault[] {
  const faults = SLOTS.flatMap((slot) => slotFaults(op, slot, input[slot]).map((found) => inFlatWords(op, slot, found, input)))
  faults.push(...topWordFaults(op, input))
  const taken = faults.filter(({ kind, path }) => kind !== 'unknown' || path.length > 1 || !op.unshownFields?.includes(String(path[0])))
  return [...new Map([...taken].reverse().sort(misplacedLast).map((fault) => [JSON.stringify(fault.path), fault])).values()].reverse()
}

function without(value: unknown, path: Path): unknown {
  const [step, ...rest] = path
  if (step === undefined || typeof value !== 'object' || value === null) return value
  const copy = (Array.isArray(value) ? [...value] : { ...value }) as Record<PropertyKey, unknown>
  if (rest.length === 0) delete copy[step]
  else copy[step] = without(copy[step], rest)
  return copy
}

export function withoutUnknownFields(op: AgentOperation, input: OperationInput): OperationInput {
  const unknown = faultsOf(op, input).filter(({ kind }) => kind === 'unknown' || kind === 'misplaced')
  return unknown.reduce<OperationInput>((left, { path, slot }) => {
    const [first] = path
    if (first === 'ifMatch' && left.ifMatch !== undefined) return { ...left, ifMatch: undefined }
    return without(left, first === slot ? path : [slot, ...path]) as OperationInput
  }, input)
}
