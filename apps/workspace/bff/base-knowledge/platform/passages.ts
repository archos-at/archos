import { quoteFound } from './quote'

const CHARS_EACH_SIDE = 3_000
const MAX_PASSAGE_CHARS = 48_000

/** The page's own text around a quote it holds; null when the quote stands in no passage short enough to read. */
export function passageAround(quote: string, page: string): string | null {
  const windowOf = (start: number, end: number) => page.slice(Math.max(0, start), end)
  const exact = page.indexOf(quote)
  if (exact >= 0) return windowOf(exact - CHARS_EACH_SIDE, exact + quote.length + CHARS_EACH_SIDE)
  for (let size = 2 * quote.length + 400; size < 2 * MAX_PASSAGE_CHARS; size *= 2) {
    const width = Math.min(size, MAX_PASSAGE_CHARS)
    for (let start = 0; start < page.length; start += Math.floor(width / 2)) {
      if (quoteFound(quote, windowOf(start, start + width))) return windowOf(start - CHARS_EACH_SIDE, start + width + CHARS_EACH_SIDE)
    }
  }
  return null
}
