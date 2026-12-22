import type { OperationName } from '../catalog'
import { isRecord } from '../json-record'
import { type Row, isEmpty } from './cell'
import { type DoorCall, type Printed, moreCalls, pageCall } from './call'
import { CHOSEN_COLUMNS, type Layout } from './columns'
import { type Answer, LIMITED_PAGE_CHARS, PAGE_CHARS, type Paging, layOut } from './page'
import { countLine, nounOfRoute, orderOf, shapeOf, sharedLine } from './shape'
import { type Receipt, receiptAnswer } from './receipt'
import { hasManyLinks, isHiddenInLists, pageLinks, table } from './table'

export { ANSWER_PAGE, type DoorCall, callOfRoute } from './call'
export { oneLine, quoted } from './cell'
export { describedText, foundText } from './operations'
export { type Receipt, recordHolding } from './receipt'

export interface Asked {
  readonly call: DoorCall
  readonly page?: number
}

const NOT_SHOWN_CHARS = 240
const CUT_NOTE = '… ends a text cut at 300 characters.'

const SIZES = ['limit', 'excerpts', 'max_count'] as const

function hasLimit(value: unknown): boolean {
  return isRecord(value) && SIZES.some((key) => typeof value[key] === 'number')
}

export function pagingOf({ call, page = 1 }: Asked, wide = false): Paging {
  const { input } = call
  const limited = wide || hasLimit(input) || hasLimit(input.query) || hasLimit(input.body)
  return { limit: limited ? LIMITED_PAGE_CHARS : PAGE_CHARS, page, again: (next) => pageCall(call, next) }
}

function leftOut({ rows, columns, aside = [] }: Layout): string[] {
  const used = new Set(columns.flatMap((column) => column.keys))
  const keys = new Set(rows.flatMap((row) => Object.entries(row).flatMap(([key, value]) => (isEmpty(value) || used.has(key) || key === 'url' || isHiddenInLists(key, row) ? [] : [key]))))
  const all = [...keys, ...aside]
  if (all.length === 0) return []
  let said = all[0] as string
  for (const [at, key] of all.slice(1).entries()) {
    if (said.length + key.length > NOT_SHOWN_CHARS) return [`Not shown: ${said} and ${all.length - at - 1} more fields.`]
    said += `, ${key}`
  }
  return [`Not shown: ${said}.`]
}

function chosenAnswer(op: Printed, call: DoorCall, body: unknown, layout: Layout): Answer {
  const { rows, columns, noun, total, atLeast, more } = layout
  const link = { label: 'url', keys: ['url'], of: (row: Row) => row.url }
  const { section, shared, cut } = table(rows, hasManyLinks(rows) ? [...columns, link] : columns)
  const line = sharedLine(shared)
  const count = countLine({ shown: rows.length, noun, total, atLeast, more, order: orderOf(rows) })
  return {
    head: [...(layout.head ?? [count]), ...(layout.facts ?? []), ...(line ? [line] : [])],
    sections: [...(layout.before ?? []), ...(rows.length > 0 ? [section] : []), ...(layout.sections ?? [])],
    notes: [...pageLinks(rows), ...(layout.notes ?? []), ...leftOut(layout), ...(cut ? [CUT_NOTE] : [])],
    calls: moreCalls(op, call, body, layout.next),
  }
}

function readAnswer(op: Printed, call: DoorCall, body: unknown): Answer {
  const chosen = CHOSEN_COLUMNS[op.name as OperationName]?.(isRecord(body) ? body : ({ result: body } as Row))
  if (chosen) return chosenAnswer(op, call, body, chosen)
  const { head, shared, sections, links } = shapeOf(body, nounOfRoute(op.name))
  return { head: [head, ...(shared ? [shared] : [])], sections, notes: links, calls: moreCalls(op, call, body) }
}

export function printAnswer(op: Printed, asked: Asked, body: unknown): string {
  return layOut(readAnswer(op, asked.call, body), pagingOf(asked))
}

export function printReceipt(asked: Asked, receipt: Receipt): string {
  const paging = pagingOf(asked)
  const replays = receipt.input.idempotencyKey !== undefined
  return layOut(receiptAnswer(receipt), replays ? paging : { ...paging, again: () => null })
}

export function printText(text: string, asked: Asked, wide = false): string {
  const paging = pagingOf(asked, wide)
  return text.length <= paging.limit && paging.page === 1 ? text : layOut({ head: [], sections: [{ blocks: text.split('\n') }] }, paging)
}

const VALUE_REST = 'The rest of the value is not shown. Return less, or write it to a file under /workspace.'

export function printValue(value: unknown): string {
  if (isEmpty(value)) return 'It returned nothing.'
  const { head, shared, sections, links } = shapeOf(value, 'returned value')
  return layOut({ head: [head, ...(shared ? [shared] : [])], sections, notes: links }, { limit: LIMITED_PAGE_CHARS, page: 1, again: () => null, rest: VALUE_REST })
}
