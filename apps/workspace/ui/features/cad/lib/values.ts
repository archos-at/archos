export interface ValueWords {
  yes: string
  no: string
  empty: string
  field?: (name: string) => string
}

/** The fields a new element takes from the last setting of its tool, listed by name. */
const FIELD_LISTS = new Set(['fromToolSettings'])

const MAX_DEPTH = 3
const FRACTION_DIGITS = 4

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0)

export function formatCadValue(
  value: unknown,
  locale: string,
  words: ValueWords,
  digits = FRACTION_DIGITS,
  depth = 0
): string {
  if (isEmpty(value)) return words.empty
  if (typeof value === 'boolean') return value ? words.yes : words.no
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)
      : String(value)
  }
  if (typeof value === 'string') return value
  if (depth >= MAX_DEPTH) return '…'
  if (Array.isArray(value))
    return value.map((entry) => formatCadValue(entry, locale, words, digits, depth + 1)).join(', ')
  if (typeof value === 'object' && value !== null) {
    const named = (name: unknown): unknown =>
      typeof name === 'string' ? (words.field?.(name) ?? name) : name
    return Object.entries(value)
      .map(([key, entry]) => {
        const said = FIELD_LISTS.has(key) && Array.isArray(entry) ? entry.map(named) : entry
        return `${named(key)}: ${formatCadValue(said, locale, words, digits, depth + 1)}`
      })
      .join(', ')
  }
  return String(value)
}

/** Two different values never print the same: a difference below the rounding shows every digit. */
export function formatPair(
  before: unknown,
  after: unknown,
  locale: string,
  words: ValueWords
): { before: string; after: string } {
  const short = {
    before: formatCadValue(before, locale, words),
    after: formatCadValue(after, locale, words),
  }
  if (short.before !== short.after || JSON.stringify(before) === JSON.stringify(after)) return short
  return {
    before: formatCadValue(before, locale, words, 15),
    after: formatCadValue(after, locale, words, 15),
  }
}
