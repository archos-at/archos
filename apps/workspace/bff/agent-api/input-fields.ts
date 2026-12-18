import { z } from 'zod'
import { schemaLayers } from './field-description'

export type Schema = z.core.$ZodType

export interface Field {
  readonly schemas: readonly Schema[]
  readonly required: boolean
}

export interface Fields {
  readonly known: ReadonlyMap<string, Field>
  readonly open: boolean
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function accepts(schema: Schema, value: unknown): boolean {
  return z.core.safeParse(schema, value).success
}

export function coreOf(schema: Schema): Schema {
  let core = schema
  for (const layer of schemaLayers(schema)) core = layer
  return core
}

function objectFields(def: z.core.$ZodObjectDef): Fields {
  const known = new Map(
    Object.entries(def.shape).map(([name, schema]): [string, Field] => [name, { schemas: [schema], required: !accepts(schema, undefined) }]),
  )
  return { known, open: def.catchall !== undefined && coreOf(def.catchall)._zod.def.type !== 'never' }
}

function together(parts: readonly Fields[], everyPartHolds: boolean): Fields {
  const known = new Map<string, Field>()
  for (const name of new Set(parts.flatMap((part) => [...part.known.keys()]))) {
    const fields = parts.map((part) => part.known.get(name))
    const held = fields.filter((field): field is Field => field !== undefined)
    const required = everyPartHolds ? held.some((field) => field.required) : fields.every((field) => field?.required === true)
    known.set(name, { schemas: held.flatMap((field) => field.schemas), required })
  }
  return { known, open: everyPartHolds ? parts.every((part) => part.open) : parts.some((part) => part.open) }
}

const FIXED_VALUES: ReadonlySet<string> = new Set(['literal', 'enum'])

function contradicts(branch: Schema, value: Record<string, unknown>): boolean {
  const fields = fieldsOf(branch, value)
  if (!fields) return true
  return [...fields.known].some(([name, field]) => {
    const fixed = field.schemas.length === 1 && FIXED_VALUES.has(coreOf(field.schemas[0] as Schema)._zod.def.type)
    return fixed && value[name] !== undefined && !accepts(field.schemas[0] as Schema, value[name])
  })
}

function branchesFor(options: readonly Schema[], value: unknown): readonly Schema[] {
  const objects = options.filter((option) => fieldsOf(option) !== null)
  if (!isObject(value)) return objects
  const whole = objects.find((option) => accepts(option, value))
  if (whole) return [whole]
  const open = objects.filter((option) => !contradicts(option, value))
  return open.length > 0 ? open : objects
}

export function fieldsOf(schema: Schema, value?: unknown): Fields | null {
  const core = coreOf(schema)
  const def = core._zod.def
  if (def.type === 'object') return objectFields(def as z.core.$ZodObjectDef)
  if (def.type === 'record') return { known: new Map(), open: true }
  if (def.type === 'intersection') {
    const { left, right } = def as z.core.$ZodIntersectionDef
    const parts = [left, right].map((side) => fieldsOf(side, value)).filter((part): part is Fields => part !== null)
    return parts.length > 0 ? together(parts, true) : null
  }
  if (def.type !== 'union') return null
  const parts = branchesFor((def as z.core.$ZodUnionDef).options, value).map((option) => fieldsOf(option, value))
  const objects = parts.filter((part): part is Fields => part !== null)
  return objects.length > 0 ? together(objects, false) : null
}

export function elementOf(schema: Schema): Schema | null {
  const def = coreOf(schema)._zod.def
  if (def.type === 'array') return (def as z.core.$ZodArrayDef).element
  if (def.type !== 'union') return null
  const lists = (def as z.core.$ZodUnionDef).options.map(elementOf).filter((element): element is Schema => element !== null)
  return lists.length === 1 ? (lists[0] as Schema) : null
}

export function recordValueOf(schema: Schema): Schema | null {
  const def = coreOf(schema)._zod.def
  return def.type === 'record' ? (def as z.core.$ZodRecordDef).valueType : null
}

export function schemasAt(schema: Schema, path: readonly PropertyKey[], value: unknown): readonly Schema[] {
  const [step, ...rest] = path
  if (step === undefined) return [schema]
  const inner = isObject(value) || Array.isArray(value) ? (value as Record<PropertyKey, unknown>)[step] : undefined
  const next =
    typeof step === 'number'
      ? [elementOf(schema)]
      : (fieldsOf(schema, value)?.known.get(String(step))?.schemas ?? [recordValueOf(schema)])
  return next.flatMap((child) => (child ? schemasAt(child, rest, inner) : []))
}
