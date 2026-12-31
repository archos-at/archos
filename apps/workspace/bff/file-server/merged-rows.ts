import type { ApiError } from '@/lib/api/errors'

type Row = Record<string, unknown>
export type Part = { path: string; answer: Row } | { path: string; refused: ApiError }

const NAMED_AT_MOST = 50

const listOf = <One>(value: unknown): One[] => (Array.isArray(value) ? value : [])
const numberOf = (value: unknown): number => (typeof value === 'number' ? value : 0)
const timeOf = (row: Row): number => Date.parse(String(row.modified)) || 0

interface SomeFiles {
  count: number
  paths: string[]
}

function together(answers: readonly Row[], key: string): Record<string, SomeFiles> {
  const some = answers.map((answer) => answer[key] as SomeFiles | undefined).filter((one) => one !== undefined)
  if (some.length === 0) return {}
  return { [key]: { count: some.reduce((sum, { count }) => sum + count, 0), paths: some.flatMap(({ paths }) => paths).slice(0, NAMED_AT_MOST) } }
}

/** An answer that ended before the rows it was asked for, because it had grown too large to send. */
const wasCut = (answer: Row, needed: number): boolean => typeof answer.next_offset === 'number' && answer.next_offset < needed

/** One page over the answers of several folders, each of which was asked for its rows up to the end of that page. By name they follow one another. */
export function mergedRows(key: 'entries' | 'files', parts: readonly Part[], { offset, limit, newestFirst }: { offset: number; limit: number; newestFirst: boolean }): Row {
  const answered = parts.filter((part) => 'answer' in part)
  const answers = answered.map(({ answer }) => answer)
  const cutShort = answered.filter(({ answer }) => wasCut(answer, offset + limit)).map(({ path }) => path)
  const silent = parts.flatMap((part) => ('refused' in part ? [{ path: part.path, reason: part.refused.message }] : []))
  const rows = answers.flatMap((answer) => listOf<Row>(answer[key]))
  const ordered = newestFirst ? rows.toSorted((one, other) => timeOf(other) - timeOf(one)) : rows
  const shown = ordered.slice(offset, offset + limit)
  const total = answers.reduce((sum, answer) => sum + numberOf(answer.total), 0)
  const goesOn = shown.length > 0 && (offset + shown.length < rows.length || answers.some((answer) => typeof answer.next_offset === 'number' && !wasCut(answer, offset + limit)))
  const unopened = [...answers.flatMap((answer) => listOf<string>(answer.unopened)), ...silent.map(({ path }) => path)]
  const unread = together(answers, 'not_read_yet')
  const wholeAnswers = Object.values(unread).every(({ count }) => count === 0) && answers.every((answer) => answer.complete === true || typeof answer.next_offset === 'number')
  return {
    [key]: shown,
    total,
    complete: wholeAnswers && !goesOn && cutShort.length === 0 && silent.length === 0 && unopened.length === 0,
    ...(goesOn ? { next_offset: offset + shown.length } : {}),
    ...(answers.some((answer) => answer.searched !== undefined) ? { searched: answers.reduce((sum, answer) => sum + numberOf(answer.searched), 0) } : {}),
    ...together(answers, 'without_text'),
    ...together(answers, 'partly_read'),
    ...unread,
    ...(unopened.length > 0 ? { unopened } : {}),
    ...(cutShort.length > 0 ? { cut_short: cutShort } : {}),
    ...(silent.length > 0 ? { not_answered: silent } : {}),
  }
}
