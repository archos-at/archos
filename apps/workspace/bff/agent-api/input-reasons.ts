import type { OperationInput } from './dispatch'
import { type Place, shownFieldsOf, subjectOf } from './flat-call'
import { sourceWords } from './id-sources'
import type { Fault } from './input-faults'
import { type Fields, fieldsOf, schemasAt } from './input-fields'
import { isRecord } from './json-record'
import { adviceKey, goesIn } from './input-repair'
import { describedWords, givenWords, pathWords, takesWords } from './input-words'
import type { AgentOperation } from './operation'

const MOST_FAULTS = 5
const MOST_FIELDS = 30

const NO_ADVICE: ReadonlyMap<string, string> = new Map()

export function fieldList(fields: Fields['known']): string {
  const names = [...fields].sort(([, a], [, b]) => Number(b.required) - Number(a.required)).map(([name, field]) => `${name}${field.required ? '*' : ''}`)
  if (names.length === 0) return 'no fields'
  return `${names.slice(0, MOST_FIELDS).join(', ')}${names.length > MOST_FIELDS ? ', …' : ''}`
}

function fieldsBeside(route: AgentOperation, shown: Fields['known'], input: OperationInput, { path, slot }: Fault): Fields['known'] {
  if (typeof path[1] === 'number' && path[0] === slot && route[slot]) {
    const item = path.slice(1, -1)
    return schemasAt(route[slot], item, input[slot]).map((schema) => fieldsOf(schema)).find((fields) => fields !== null)?.known ?? shown
  }
  const [first, ...rest] = path.slice(0, -1)
  const field = first === undefined ? undefined : shown.get(String(first))
  if (!field) return shown
  const slotValue = input[slot]
  const held = isRecord(slotValue) ? slotValue[String(first)] : undefined
  const at = rest.reduce<unknown>((value, step) => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[String(step)] : undefined), held)
  const inner = field.schemas.flatMap((schema) => schemasAt(schema, rest, held)).map((schema) => fieldsOf(schema, at))
  return inner.find((fields) => fields !== null)?.known ?? shown
}

function missingText(fault: Fault, operation: string): string {
  const described = describedWords(fault.schemas)
  const source = sourceWords(operation, String(fault.path.at(-1)), described)
  const said = [described || takesWords(fault.schemas), ...(source ? [source] : [])].join('; ')
  return `needs "${pathWords(fault.path)}" (${said})`
}

function wrongText(fault: Fault, secret: boolean): string {
  const where = fault.path.length > 0 ? `"${pathWords(fault.path)}"` : 'its input'
  if (fault.said) return `does not take ${where} as sent: ${fault.said.replace(/\.$/, '')}`
  const described = describedWords(fault.schemas)
  return `takes ${takesWords(fault.schemas)} for ${where}${described ? ` (${described})` : ''}${secret ? '' : `, not ${givenWords(fault.value)}`}`
}

function faultText(fault: Fault, operation: string, advice: ReadonlyMap<string, string>, secret: boolean): string {
  const where = `"${pathWords(fault.path)}"`
  const said = advice.get(adviceKey(fault.path))
  if (fault.kind === 'missing') return missingText(fault, operation)
  if (fault.kind === 'wrong') return `${wrongText(fault, secret)}${said ? `; ${said}` : ''}`
  if (fault.kind === 'misplaced') return `takes ${where} at the top of input, not in ${fault.slot}`
  return `has no field ${where}${said ? `; ${said}` : ''}`
}

export function reasonsOf(place: Place, route: AgentOperation, input: OperationInput, faults: readonly Fault[], advice = NO_ADVICE): string {
  const shown = shownFieldsOf(route, place, input)
  const found = new Set(advice.values())
  const told = faults.filter((fault) => fault.kind !== 'missing' || !found.has(goesIn(fault.path)))
  const said = told.slice(0, MOST_FAULTS).map((fault) => faultText(fault, place.op.name, advice, route.sensitivity === 'secret'))
  const lost = faults.find((fault) => fault.kind === 'unknown' && !advice.has(adviceKey(fault.path)))
  const takes = lost ? [`it takes ${fieldList(fieldsBeside(route, shown, input, lost))}${lost.path.length > 1 ? ' there' : ''}`] : []
  const more = told.length > MOST_FAULTS ? [`and ${told.length - MOST_FAULTS} more`] : []
  return `${subjectOf(place)} ${[...said, ...more, ...takes].join('; ')}`
}

export function faultsText(route: AgentOperation, input: OperationInput, faults: readonly Fault[]): string {
  return reasonsOf({ op: route }, route, input, faults)
}
