import { UnprocessableError, UpstreamError, type ApiError } from '@/lib/api/errors'
import type { CadElements } from './read-wire'
import { CAD_LIMITS } from './wire'

export type MatchedRows = Pick<CadElements, 'rows' | 'total'>
export type ReadRows = (input: Record<string, unknown>) => Promise<Record<string, unknown>>

export const refusedLine = (message: string, reason = 'invalid'): ApiError =>
  new UnprocessableError(`${message} Nothing was changed.`, { reason, changed: 'none' })

const isPage = (found: Record<string, unknown>): found is Record<string, unknown> & MatchedRows =>
  Array.isArray(found.rows) && typeof found.total === 'number'

/** Every element of the open model that matches, page by page, or a refusal where they are more than `most`. */
export async function everyMatch(readRows: ReadRows, chosen: Record<string, unknown>, most: number): Promise<MatchedRows['rows']> {
  const rows: MatchedRows['rows'] = []
  for (;;) {
    const found = await readRows({ ...chosen, limit: CAD_LIMITS.rows, offset: rows.length })
    if (!isPage(found)) throw new UpstreamError('The CAD program sent elements that could not be read.')
    if (found.total > most) throw refusedLine(`One line reaches at most ${most} elements, and ${found.total} match.`)
    rows.push(...found.rows)
    if (found.rows.length === 0 || rows.length >= found.total) return rows
  }
}
