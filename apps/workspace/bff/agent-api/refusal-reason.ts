import { type JsonSchemaNode, toJsonSchema } from '@/lib/api/zod-json-schema'
import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS } from './catalog'
import { flatFieldsOf } from './flat-input'
import type { Fault } from './input-faults'
import { isRecord } from './json-record'
import { ANSWER_PAGE } from './print/call'

/** The door's own reasons. A refusal it has none of its own for is recorded under the code it answered with. */
export type DoorReason =
  | 'missing_field'
  | 'unknown_field'
  | 'misplaced_field'
  | 'wrong_value'
  | 'unknown_variant'
  | 'wrong_shelf'
  | 'field_twice'
  | 'bad_call'
  | 'input_not_object'
  | 'bad_page'
  | 'paged_write'
  | 'needs_person'
  | 'declined'
  | 'script_error'
  | 'script_syntax'
  | 'script_call_refused'
  | 'script_timeout'
  | 'script_call_limit'
  | 'script_runs_limit'
  | 'runner_busy'
  | 'runner_failed'
  | 'runner_unavailable'
  | 'cancelled'

/** Why a call was refused. It carries names this repository declares and never a value or a word of the caller's. */
export interface Why {
  readonly reason?: DoorReason
  readonly fields?: readonly string[]
}

const UNDECLARED = '?'
const MOST_FIELDS = 8

const DOOR_WORDS = ['name', 'input', 'query', 'domain', 'limit', 'code', 'field', 'variant', 'view', 'act', 'kind', 'shelf', 'source', 'language', 'operations', 'timeoutSeconds', 'idempotencyKey', 'ifMatch', ANSWER_PAGE]

function namesIn(node: unknown, into: Set<string>): void {
  if (Array.isArray(node)) return node.forEach((each) => namesIn(each, into))
  if (!isRecord(node)) return
  if (isRecord(node.properties)) Object.keys(node.properties).forEach((name) => into.add(name))
  Object.values(node).forEach((each) => namesIn(each, into))
}

let declared: ReadonlySet<string> | undefined

function declaredNames(): ReadonlySet<string> {
  if (declared) return declared
  const names = new Set<string>(DOOR_WORDS)
  for (const op of AGENT_OPERATIONS) {
    for (const name of flatFieldsOf(op).known.keys()) names.add(name)
    for (const schema of [op.params, op.query, op.body]) {
      if (!schema) continue
      try {
        namesIn(toJsonSchema(schema) as JsonSchemaNode, names)
      } catch {
        continue
      }
    }
  }
  for (const op of BACKEND_OPERATIONS) namesIn(op.inputSchema, names)
  declared = names
  return names
}

export function fieldNames(paths: readonly (readonly PropertyKey[])[]): string[] {
  const names = declaredNames()
  const written = paths.map((path) =>
    path
      .filter((step): step is string => typeof step === 'string')
      .map((step) => (names.has(step) ? step : UNDECLARED))
      .join('.'),
  )
  return [...new Set(written.filter(Boolean))].sort().slice(0, MOST_FIELDS)
}

const OF_FAULT: Readonly<Record<Fault['kind'], DoorReason>> = {
  unknown: 'unknown_field',
  misplaced: 'misplaced_field',
  missing: 'missing_field',
  wrong: 'wrong_value',
}

const WORST_FIRST: readonly Fault['kind'][] = ['unknown', 'misplaced', 'missing', 'wrong']

export function whyFaults(faults: readonly { readonly kind: Fault['kind']; readonly path: readonly PropertyKey[] }[]): Why {
  const worst = WORST_FIRST.find((kind) => faults.some((fault) => fault.kind === kind))
  return { reason: worst ? OF_FAULT[worst] : 'wrong_value', fields: fieldNames(faults.map((fault) => fault.path)) }
}

export const whyIssues = (issues: readonly { readonly path: readonly PropertyKey[] }[]): Why => whyFaults(issues.map(({ path }) => ({ kind: 'wrong', path })))

/** The fields a route or a backend named in its own refusal of the input: Zod issues or FastAPI's. */
export function whyAnswered(body: unknown): Why {
  if (!isRecord(body)) return {}
  const issues = Array.isArray(body.details) ? body.details : Array.isArray(body.detail) ? body.detail : []
  const paths = issues.flatMap((issue) => {
    const path = isRecord(issue) ? (issue.path ?? issue.loc) : undefined
    return Array.isArray(path) ? [path.filter((step) => step !== 'body') as PropertyKey[]] : []
  })
  return paths.length > 0 ? { fields: fieldNames(paths) } : {}
}
