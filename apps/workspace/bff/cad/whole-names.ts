import type { CadChangeRow } from './wire'

export const COMPOSITE = 'Construction_CompositeName'

const LEAST_OF_A_NAME = 8
const TITLE_CHARS = 100

const namesIn = (rows: readonly CadChangeRow[], side: 'before' | 'after'): Set<string> =>
  new Set(rows.flatMap((row) => (row.field === COMPOSITE && typeof row[side] === 'string' ? [row[side]] : [])))

function startIn(title: string, name: string): string | null {
  for (let length = name.length - 1; length >= LEAST_OF_A_NAME; length -= 1) {
    const start = name.slice(0, length)
    if (title.includes(start)) return start.trimEnd()
  }
  return null
}

/** A build-up cut short in the title can be the name of another one, so the title says the whole name of what is set. */
export function withWholeNames(title: string, rows: readonly CadChangeRow[]): string {
  const former = namesIn(rows, 'before')
  let whole = title
  for (const name of namesIn(rows, 'after')) {
    if (whole.includes(name)) continue
    const start = startIn(whole, name)
    if (!start || former.has(start)) continue
    const corrected = whole.replace(start, () => name)
    if (corrected.length <= TITLE_CHARS) whole = corrected
  }
  return whole
}
