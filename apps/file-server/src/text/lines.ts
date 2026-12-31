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

function excerpt(page: string, start: number, end: number, context: number): { text: string; to: number } {
  const [from, to] = rangeOf(page, start, end, context)
  if (to - from <= LONGEST_LINE) return { text: page.slice(from, to), to }
  const first = Math.max(from, start - LONGEST_LINE / 2)
  const last = Math.min(to, first + LONGEST_LINE)
  return { text: `${first > from ? '… ' : ''}${page.slice(first, last).toWellFormed()}${last < to ? ' …' : ''}`, to: last }
}

class Lines {
  readonly #wanted: Pick<Search, 'context' | 'lines'>
  readonly #found: FoundLine[]
  #shownTo = -1

  constructor(wanted: Search, found: FoundLine[]) {
    this.#wanted = wanted
    this.#found = found
  }

  get full(): boolean {
    return this.#found.length >= this.#wanted.lines
  }

  add(page: string, number: number, start: number, end: number): void {
    if (start < this.#shownTo) return
    const { text, to } = excerpt(page, start, end, this.#wanted.context)
    this.#found.push({ page: number, text: text.trim() })
    this.#shownTo = to
  }
}

/** Counts what fits without keeping it: a single letter stands millions of times in a long text. */
function countIn(text: string, expression: RegExp, onPlace: (start: number, end: number) => void): number {
  let count = 0
  expression.lastIndex = 0
  for (let match = expression.exec(text); match; match = expression.exec(text)) {
    if (match[0] === '') {
      expression.lastIndex += 1
      continue
    }
    count += 1
    onPlace(match.index, match.index + match[0].length)
  }
  return count
}

interface Place {
  text: string
  number: number
  start: number
  end: number
}

function searchEach(texts: Iterable<string>, search: Search, show: (place: Place, lines: Lines) => void): FoundText {
  const found: FoundText = { count: 0, pages: [], lines: [] }
  let number = 0
  for (const text of texts) {
    number += 1
    const lines = new Lines(search, found.lines)
    const count = countIn(text, search.expression, (start, end) => {
      if (!lines.full) show({ text, number, start, end }, lines)
    })
    if (count === 0) continue
    found.count += count
    found.pages.push(number)
  }
  return found
}

/** Searches pages whose keys are kept beside them, and opens the pages themselves only where something is shown. */
export function searchExact(keys: readonly string[], pagesOf: () => readonly string[], search: Search): FoundText {
  let pages: readonly string[] | null = null
  let traced: { number: number; page: string; from: Uint32Array } | null = null
  return searchEach(keys, search, ({ number, start, end }, lines) => {
    if (traced?.number !== number) {
      pages ??= pagesOf()
      const page = pages[number - 1] ?? ''
      traced = { number, page, from: foldPage(page, true).from as Uint32Array }
    }
    const { page, from } = traced
    lines.add(page, number, from[start] ?? 0, (from[end - 1] ?? 0) + 1)
  })
}

function* whole(pages: readonly string[]): Generator<string> {
  for (const page of pages) yield wholeWords(page)
}

export const searchPages = (pages: readonly string[], search: Search): FoundText =>
  searchEach(whole(pages), search, ({ text, number, start, end }, lines) => lines.add(text, number, start, end))
