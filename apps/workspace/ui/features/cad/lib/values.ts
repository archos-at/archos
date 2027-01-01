import type { Measure } from './field-names'

export interface ValueWords {
  yes: string
  no: string
  empty: string
  field?: (name: string) => string
  measure?: (name: string) => Measure | null
}

/** The fields a new element takes from the last setting of its tool, listed by name. */
const FIELD_LISTS = new Set(['fromToolSettings'])

const MAX_DEPTH = 3
const FRACTION_DIGITS = 4
const SPACE = '\u00A0'
const UNITS: Record<Exclude<Measure, 'length'>, string> = { area: `${SPACE}m²`, volume: `${SPACE}m³`, angle: '°' }
const EVERY_DIGIT = 15

const WITH_ITS_UNIT = /(\d) (?=(?:[mck]?m[²³]?|dB|%|°)(?![\p{L}\d]))/gu
const WITH_ITS_NUMBER = /(?<![\p{L}\d])(\p{Lu}[\p{L}\d]{0,3}) (?=\d)|(\d) (?=×|\p{Lu})|(×) /gu

export const keptTogether = (text: string): string =>
  text.replace(WITH_ITS_UNIT, `$1${SPACE}`).replace(WITH_ITS_NUMBER, (_, ...[name, count, times]: string[]) => `${name ?? count ?? times}${SPACE}`)

const lengthsIn = (values: readonly unknown[]): number[] =>
  values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))

/** What the CAD program measures in metres, as an architect says it: a wall in cm, a storey in m. */
function formatMeasure(value: number, beside: readonly number[], measure: Measure, locale: string, digits: number): string {
  const print = (number: number, least: number, most: number): string =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: least,
      maximumFractionDigits: digits > FRACTION_DIGITS ? digits : most,
    }).format(number)
  if (measure !== 'length') return `${print(value, 0, 2)}${UNITS[measure]}`
  const small = [value, ...beside].every((one) => Math.abs(one) < 1)
  return small ? `${print(Number((value * 100).toPrecision(12)), 0, 1)}${SPACE}cm` : `${print(value, 2, 3)}${SPACE}m`
}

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
        const measure = typeof entry === 'number' ? (words.measure?.(key) ?? null) : null
        return `${named(key)}: ${
          measure ? formatMeasure(entry, [], measure, locale, digits) : formatCadValue(said, locale, words, digits, depth + 1)
        }`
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
  words: ValueWords,
  field: string | null = null,
  largestBeside = 0
): { before: string; after: string } {
  const measure = field ? (words.measure?.(field) ?? null) : null
  const print = (value: unknown, digits = FRACTION_DIGITS): string =>
    measure && typeof value === 'number' && Number.isFinite(value)
      ? formatMeasure(value, lengthsIn([before, after, largestBeside]), measure, locale, digits)
      : formatCadValue(value, locale, words, digits)
  const short = { before: print(before), after: print(after) }
  if (short.before !== short.after || JSON.stringify(before) === JSON.stringify(after)) return short
  return { before: print(before, EVERY_DIGIT), after: print(after, EVERY_DIGIT) }
}
