import { isRecord } from '../json-record'
import { type Row, isEmpty, oneLine } from './cell'
import { type Column, table } from './table'

const effectOf = (op: Row): string => {
  if (op.readOnly) return 'reads'
  const when = typeof op.destructiveWhen === 'string' ? `, destroys with ${op.destructiveWhen}` : ''
  return op.destructive && when === '' ? 'destroys' : `writes${when}`
}

const codeOf = (op: Row): string | null => (op.codeOnly ? 'only in a script-run script' : typeof op.codeOnlyWhen === 'string' ? `in a script-run script for ${op.codeOnlyWhen}` : null)

const column = (label: string, of: Column['of']): Column => ({ label, keys: [label], of })

const OPERATION_COLUMNS = [
  column('name', (op) => op.name),
  column('effect', effectOf),
  column('call with', (op) => op.callWith),
  column('what it does', (op) => op.summary),
  column('input', (op) => op.input),
  column('area', (op) => op.domain),
  column('runs', codeOf),
]

export interface Found {
  readonly total: number
  readonly operations: readonly Row[]
  readonly match?: Row
  readonly next: string
}

export function foundText({ total, operations, match, next }: Found): string {
  const { section, shared } = table(operations, OPERATION_COLUMNS)
  const count = total === 0 ? 'No operation matches.' : `${operations.length < total ? `${operations.length} of ${total}` : total} operation${total === 1 ? ' matches' : 's match'}, best first.`
  const head = [count, ...(shared.length > 0 ? [`All rows: ${shared.join('; ')}.`] : [])].join('\n')
  return [
    head,
    ...(operations.length > 0 ? [[section.lead, ...section.blocks].join('\n')] : []),
    ...(match ? [`Clear match: ${String(match.name)}${typeof match.variant === 'string' ? `, ${match.variant}` : ''}.`, describedBody(match)] : []),
    next,
  ].join('\n\n')
}

const DESCRIBED_IN_HEAD: ReadonlySet<string> = new Set(['name', 'variant', 'domain', 'summary', 'description', 'annotations', 'variants', 'discriminator', 'inputSchema', 'answer', 'scriptAnswer', 'next', 'destructiveWhen', 'field', 'layered', 'tier'])

function effectLine({ annotations, destructiveWhen, domain }: Row): string {
  const hints = isRecord(annotations) ? annotations : {}
  const effect = effectOf({ readOnly: hints.readOnlyHint, destructive: hints.destructiveHint, destructiveWhen })
  return `It ${effect}${!hints.readOnlyHint && hints.idempotentHint ? '; sending it twice changes nothing more' : ''}. Area: ${String(domain)}.`
}

export function describedText(op: Row): string {
  const variant = typeof op.variant === 'string' ? `, variant ${op.variant}` : ''
  return `${String(op.name)}${variant}: ${String(op.summary).replace(/\.$/, '')}. ${effectLine(op)}\n\n${describedBody(op)}`
}

function describedBody(op: Row): string {
  const variants = isRecord(op.variants) ? Object.entries(op.variants).map(([value, line]) => `${value}: ${oneLine(String(line))}`) : []
  const rest = Object.entries(op).flatMap(([key, value]) => (DESCRIBED_IN_HEAD.has(key) || isEmpty(value) ? [] : [`${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`]))
  const schema = `${op.layered ? 'Outline of the input' : 'Input'}${typeof op.field === 'string' ? ` at ${op.field}` : ''}, JSON Schema:\n${JSON.stringify(op.inputSchema)}`
  return [
    String(op.description),
    ...(variants.length > 0 ? [`Values of ${String(op.discriminator)}:\n${variants.join('\n')}`] : []),
    ...(rest.length > 0 ? [rest.join('\n')] : []),
    schema,
    `Answer: ${String(op.answer)}`,
    ...(typeof op.scriptAnswer === 'string' ? [`A script-run call resolves to:\n${op.scriptAnswer}`] : []),
    ...(typeof op.next === 'string' ? [op.next] : []),
  ].join('\n\n')
}
