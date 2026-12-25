import { isDeepStrictEqual } from 'node:util'
import { type OperationName, findOperation } from '../catalog'
import { type OperationInput, OperationInputError, validateOperationInput } from '../dispatch'
import { isRecord } from '../json-record'
import type { AgentOperation } from '../operation'
import { type DoorCall, callOfRoute, callText, fitsOnALine } from './call'
import { type Row, isEmpty, isLong, label, plain, quoted, quotedWord } from './cell'
import type { Answer, Section } from './page'
import { nounOfRoute, shapeOf } from './shape'
import { FOLLOW, REPLACES_WITHOUT_SAYING, UNDONE_BY_THE_PERSON, type RouteCall, UNDO, idOf, nextOf } from './undo'
import { whatStayedBehind, whenSearchUsesIt } from './wiki-page-layout'

export interface Receipt {
  readonly op: AgentOperation
  readonly input: OperationInput
  readonly body: unknown
  readonly before?: Row
  readonly replayed?: true
  readonly mayCall?: (op: AgentOperation) => boolean
}

interface Change {
  readonly key: string
  readonly from: unknown
  readonly to: unknown
}

const NAME_KEYS = ['name', 'title', 'displayName', 'filename'] as const
const KEPT_KEYS = ['id', 'status', 'revision', 'contentHash', 'version'] as const

export function recordHolding(body: unknown, keys: readonly string[]): Row {
  if (!isRecord(body)) return {}
  const inner = Object.values(body).filter(isRecord)
  const holding = [body, ...inner].find((record) => keys.some((key) => key in record))
  return holding ?? (inner.length === 1 && Object.keys(body).length === 1 ? (inner[0] as Row) : body)
}

const recordOf = (body: unknown): Row => recordHolding(body, ['id', ...NAME_KEYS])

const same = (one: unknown, other: unknown): boolean => (isEmpty(one) && isEmpty(other)) || isDeepStrictEqual(one, other)

function changesOf({ input, body, before }: Receipt): Change[] {
  if (!before || !isRecord(input.body)) return []
  const sentBody = input.body
  const after = recordHolding(body, Object.keys(sentBody))
  return Object.entries(sentBody).flatMap(([key, sent]) => (key in before ? [{ key, from: before[key], to: key in after ? after[key] : sent }] : []))
}

const said = (value: unknown): string => (isEmpty(value) ? 'nothing' : typeof value === 'string' ? quotedWord(value) : plain(value))

function changeBlock({ key, from, to }: Change): string {
  if (!isLong(from) && !isLong(to)) return `${label(key)}: ${said(from)} → ${said(to)}`
  const now = isLong(to) ? `now as sent, ${plain(to).length} characters` : `now ${said(to)}`
  return isEmpty(from) ? `${label(key)}: ${now}; before: nothing` : `${label(key)}: ${now}; before:\n${quoted(typeof from === 'string' ? from : plain(from))}`
}

function offered(route: OperationName, mayCall: Receipt['mayCall']): AgentOperation | null {
  const op = findOperation(route)
  return op && op.tier !== 'code' && (mayCall?.(op) ?? true) ? op : null
}

function callable(call: RouteCall, mayCall: Receipt['mayCall']): DoorCall | null {
  const op = offered(call.route, mayCall)
  if (!op) return null
  try {
    validateOperationInput(op, call.input)
  } catch (error) {
    if (error instanceof OperationInputError) return null
    throw error
  }
  return callOfRoute(op.name, call.input)
}

function filledIn(route: OperationName, input: OperationInput, body: Row): OperationInput | null {
  const wanted = Object.keys(findOperation(route)?.params?.shape ?? {})
  const params = wanted.map((key) => [key, input.params?.[key] ?? idOf(body, key)] as const)
  return params.every((entry): entry is [string, string] => entry[1] !== null) ? { params: Object.fromEntries(params) } : null
}

function nextCall(table: typeof UNDO, { op, input, body, mayCall }: Receipt): { route?: OperationName; call?: DoorCall | null } | null {
  const answered = isRecord(body) ? body : {}
  const next = nextOf(table, op.name, { sent: isRecord(input.body) ? input.body : {}, body: answered, params: input.params ?? {} })
  if (!next?.route) return next && {}
  const given = next.input ?? filledIn(next.route, input, answered)
  return { route: next.route, call: given && callable({ route: next.route, input: given }, mayCall) }
}

function oldValues(op: AgentOperation, before: Row, changed: readonly Change[]): Row[] {
  const fields = op.body && 'shape' in op.body && isRecord(op.body.shape) ? Object.keys(op.body.shape).filter((key) => key in before) : []
  const changes = changed.map(({ key }) => key)
  const tried = op.method === 'PUT' && fields.length > 0 ? [fields] : [changes, fields]
  return tried.map((keys) => Object.fromEntries(keys.filter((key) => key in before && before[key] !== undefined).map((key) => [key, before[key]])))
}

function sameCallBack({ op, input, mayCall }: Receipt, bodies: readonly Row[]): DoorCall | null {
  for (const body of bodies) {
    const call = callable({ route: op.name as OperationName, input: { ...(input.params ? { params: input.params } : {}), body } }, mayCall)
    if (call) return call
  }
  return null
}

function undoLine(receipt: Receipt, changed: readonly Change[]): string {
  const { op, before, mayCall } = receipt
  if (before && changed.length > 0) {
    const call = sameCallBack(receipt, oldValues(op, before, changed))
    return call && fitsOnALine(call) ? `Undo: ${callText(call)}` : 'Undo: the same call with the old values shown here.'
  }
  const next = nextCall(UNDO, receipt)
  if (next?.call) return `Undo: ${callText(next.call)}`
  if (next && !next.route) return ''
  if (next?.route && !offered(next.route, mayCall)) return 'This connection has no operation that undoes it.'
  if (next?.route) {
    const { name, input: variant } = callOfRoute(next.route, {})
    return `To undo it, use ${name}${Object.entries(variant).map(([key, value]) => ` with ${key} ${String(value)}`).join('')}.`
  }
  const where = UNDONE_BY_THE_PERSON[op.name as OperationName]
  if (where) return `The person can undo it ${where}; you cannot.`
  return op.method === 'PATCH' || op.method === 'PUT' || REPLACES_WITHOUT_SAYING.has(op.name) ? 'The old value is not known here, so there is no call that takes this back.' : 'This cannot be undone.'
}

function nameOf(body: unknown, before?: Row): string {
  const record = recordOf(body)
  const name = NAME_KEYS.map((key) => record[key] ?? before?.[key]).find((value) => typeof value === 'string' && !isEmpty(value) && !isLong(value))
  return name === undefined ? '' : `: ${quotedWord(String(name))}`
}

function updateSections(changed: readonly Change[], unchanged: readonly Change[], body: unknown): Section[] {
  const record = recordOf(body)
  const kept = KEPT_KEYS.flatMap((key) => (isEmpty(record[key]) || [...changed, ...unchanged].some((change) => change.key === key) ? [] : [`${key}: ${plain(record[key])}`]))
  const already = unchanged.filter(({ to }) => !isEmpty(to) && !isLong(to)).map(({ key, to }) => `${label(key)}: ${said(to)}, as before`)
  return [{ blocks: [...changed.map(changeBlock), ...already, ...kept] }].filter(({ blocks }) => blocks.length > 0)
}

/** A long text the caller has just sent is not sent back: what the answer adds would lie pages behind it. */
function withoutTextsSent(body: unknown, sent: unknown): unknown {
  if (!isRecord(body) || !isRecord(sent)) return body
  const isSentText = (key: string, value: unknown): value is string => typeof value === 'string' && isLong(value) && isLong(sent[key])
  return Object.fromEntries(
    Object.entries(body).map(([key, value]) => [key, isSentText(key, value) ? `saved, ${value.length} characters` : withoutTextsSent(value, sent)])
  )
}

export function receiptAnswer(receipt: Receipt): Answer {
  const { op, before } = receipt
  const body = withoutTextsSent(receipt.body, receipt.input.body)
  const known = changesOf(receipt)
  const changed = known.filter(({ from, to }) => !same(from, to))
  const summary = `${op.summary.replace(/\.$/, '')}${nameOf(body, before)}.`
  if (known.length > 0 && changed.length === 0 && known.length === Object.keys(receipt.input.body as Row).length) {
    return { head: [`Nothing changed: ${known.map(({ key, to }) => `${label(key)} was ${isLong(to) ? 'the same text' : said(to)}`).join(', ')} already.`], sections: [] }
  }
  if (isRecord(receipt.input.body) && receipt.input.body.dryRun === true) {
    return { head: [`Dry run, nothing was written: ${summary}`], sections: isEmpty(body) ? [] : [...shapeOf(body, nounOfRoute(op.name)).sections] }
  }
  if (isRecord(body) && body.created === false) {
    const already = body.supersededId ? 'Nothing new to add: it was already there. The note it corrects was removed.' : 'Nothing new: it was already there.'
    return { head: [already], sections: [...shapeOf(body, nounOfRoute(op.name)).sections] }
  }
  const follow = nextCall(FOLLOW, receipt)?.call
  const { sections, links } = known.length > 0 ? { sections: updateSections(changed, known.filter((change) => !changed.includes(change)), body), links: [] } : isEmpty(body) ? { sections: [], links: [] } : shapeOf(body, nounOfRoute(op.name))
  return {
    head: [`${receipt.replayed ? 'Done before under this key, not run again' : follow ? 'Started' : 'Done'}: ${summary}`],
    sections,
    notes: [...links, ...(isRecord(body) ? [...whatStayedBehind(body), ...whenSearchUsesIt(body)] : [])],
    calls: [follow ? `Follow it: ${callText(follow)}` : '', undoLine(receipt, changed)].filter((line) => line !== ''),
  }
}
