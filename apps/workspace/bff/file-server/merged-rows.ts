import type { ApiError } from '@/lib/api/errors'

type Row = Record<string, unknown>
export type Part = { answer: Row } | { path: string; refused: ApiError }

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

/** One page over the answers of several folders, each of which was asked for its rows up to the end of that page. By name they follow one another. */
export function mergedRows(key: 'entries' | 'files', parts: readonly Part[], { offset, limit, newestFirst }: { offset: number; limit: number; newestFirst: boolean }): Row {
  const answers = parts.flatMap((part) => ('answer' in part ? [part.answer] : []))
  const silent = parts.flatMap((part) => ('refused' in part ? [{ path: part.path, reason: part.refused.message }] : []))
  const rows = answers.flatMap((answer) => listOf<Row>(answer[key]))
  const ordered = newestFirst ? rows.toSorted((one, other) => timeOf(other) - timeOf(one)) : rows
  const shown = ordered.slice(offset, offset + limit)
  const total = answers.reduce((sum, answer) => sum + numberOf(answer.total), 0)
  const goesOn = offset + shown.length < total && shown.length > 0
  const unopened = [...answers.flatMap((answer) => listOf<string>(answer.unopened)), ...silent.map(({ path }) => path)]
  const unread = together(answers, 'not_read_yet')
  const wholeAnswers = Object.values(unread).every(({ count }) => count === 0) && answers.every((answer) => answer.complete === true || typeof answer.next_offset === 'number')
  return {
    [key]: shown,
    total,
    complete: wholeAnswers && !goesOn && silent.length === 0 && unopened.length === 0,
    ...(goesOn ? { next_offset: offset + shown.length } : {}),
    ...(answers.some((answer) => answer.searched !== undefined) ? { searched: answers.reduce((sum, answer) => sum + numberOf(answer.searched), 0) } : {}),
    ...together(answers, 'without_text'),
    ...together(answers, 'partly_read'),
    ...unread,
    ...(unopened.length > 0 ? { unopened } : {}),
    ...(silent.length > 0 ? { not_answered: silent } : {}),
  }
}
