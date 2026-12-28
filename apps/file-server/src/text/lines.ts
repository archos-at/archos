import { foldPage, wholeWords } from './wording.ts'

export interface FoundLine {
  page: number
  text: string
}

export interface FoundText {
  count: number
  pages: number[]
  lines: FoundLine[]
}

export interface Search {
  expression: RegExp
  mode: 'exact' | 'regex'
  context: number
  /** How many lines are wanted of one file; 0 for none. */
  lines: number
}

const LONGEST_LINE = 1200

function rangeOf(page: string, start: number, end: number, context: number): [number, number] {
  let from = page.lastIndexOf('\n', start - 1) + 1
  let to = page.indexOf('\n', Math.max(start, end - 1))
  if (to < 0) to = page.length
  for (let more = 0; more < context && from > 0; more += 1) from = page.lastIndexOf('\n', from - 2) + 1
  for (let more = 0; more < context && to < page.length; more += 1) {
    const next = page.indexOf('\n', to + 1)
    to = next < 0 ? page.length : next
  }
  return [from, to]
}

/** The lines around a place, shortened around it when a table or a paragraph is one endless line. */
function excerpt(page: string, start: number, end: number, context: number): { text: string; to: number } {
  const [from, to] = rangeOf(page, start, end, context)
  if (to - from <= LONGEST_LINE) return { text: page.slice(from, to), to }
  const first = Math.max(from, start - LONGEST_LINE / 2)
  const last = Math.min(to, first + LONGEST_LINE)
  return { text: `${first > from ? '… ' : ''}${page.slice(first, last).toWellFormed()}${last < to ? ' …' : ''}`, to: last }
}

interface Place {
  start: number
  end: number
}

function linesOf(page: string, number: number, places: Iterable<Place>, search: Search, found: FoundLine[]): void {
  let shownTo = -1
  for (const { start, end } of places) {
    if (found.length >= search.lines) return
    if (start < shownTo) continue
    const { text, to } = excerpt(page, start, end, search.context)
    found.push({ page: number, text: text.trim() })
    shownTo = to
  }
}

function placesOf(expression: RegExp, text: string): Place[] {
  const places: Place[] = []
  expression.lastIndex = 0
  for (let match = expression.exec(text); match; match = expression.exec(text)) {
    if (match[0] === '') expression.lastIndex += 1
    else places.push({ start: match.index, end: match.index + match[0].length })
  }
  return places
}

/** Searches pages whose keys are kept beside them, and opens the pages themselves only where something was found. */
export function searchExact(keys: readonly string[], pagesOf: () => readonly string[], search: Search): FoundText {
  const found: FoundText = { count: 0, pages: [], lines: [] }
  for (const [index, key] of keys.entries()) {
    const places = placesOf(search.expression, key)
    if (places.length === 0) continue
    found.count += places.length
    found.pages.push(index + 1)
    if (found.lines.length >= search.lines) continue
    const page = pagesOf()[index] ?? ''
    const { from } = foldPage(page, true)
    if (!from) continue
    linesOf(page, index + 1, places.map(({ start, end }) => ({ start: from[start] ?? 0, end: (from[end - 1] ?? 0) + 1 })), search, found.lines)
  }
  return found
}

export function searchPages(pages: readonly string[], search: Search): FoundText {
  const found: FoundText = { count: 0, pages: [], lines: [] }
  for (const [index, page] of pages.entries()) {
    const text = wholeWords(page)
    const places = placesOf(search.expression, text)
    if (places.length === 0) continue
    found.count += places.length
    found.pages.push(index + 1)
    if (found.lines.length < search.lines) linesOf(text, index + 1, places, search, found.lines)
  }
  return found
}
