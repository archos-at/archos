export const MIN_QUOTE_WORDS = 3
export const MIN_QUOTE_CHARS = 15

const EQUIVALENTS: readonly [RegExp, string][] = [
  [/[\u2018\u2019\u201a\u201b\u2032\u00b4`]/g, "'"],
  [/[\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb\u2039\u203a]/g, '"'],
  [/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufffe]/g, '-'],
  [/\u00ad/g, ''],
  [/(?<=\p{L})-\s+(?=\p{L})/gu, '-'],
  [/\s+/gu, ' '],
]

export function normalizeForQuote(text: string): string {
  let normalized = text.normalize('NFKC')
  for (const [pattern, replacement] of EQUIVALENTS) normalized = normalized.replace(pattern, replacement)
  return normalized.trim().toLocaleLowerCase('de')
}

export function quoteLongEnough(quote: string): boolean {
  const normalized = normalizeForQuote(quote)
  return normalized.length >= MIN_QUOTE_CHARS || normalized.split(' ').filter(Boolean).length >= MIN_QUOTE_WORDS
}

const withoutHyphenation = (text: string): string => normalizeForQuote(text).replace(/(?<=\p{L})-(?=\p{L})/gu, '')

export function quoteFound(quote: string, text: string): boolean {
  if (!quoteLongEnough(quote)) return false
  return withoutHyphenation(text).includes(withoutHyphenation(quote))
}

/** What an agent may approve on: at least one quote long enough to be a statement, not only a name or a date. */
export const MIN_STATEMENT_WORDS = 4

const wordsIn = (text: string) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length

export const quotesCarryAStatement = (quotes: readonly string[]): boolean => quotes.some((quote) => wordsIn(quote) >= MIN_STATEMENT_WORDS)
