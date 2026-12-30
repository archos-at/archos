import { foldDiacritics, latinize } from '@/lib/text/latinize'

/** „Müller“ is typed as „Muller“ and as „Mueller“, and every one of the three finds every other. */
const spellings = (text: string): string[] => [foldDiacritics(text), latinize(text)].map((spelling) => spelling.toLocaleLowerCase('de'))

export function matchesEveryWord(fields: readonly (string | null | undefined)[], query: string): boolean {
  return wordsMissingIn(fields, query).length === 0
}

/** The words of the query, as typed, that none of these fields holds. */
export function wordsMissingIn(fields: readonly (string | null | undefined)[], query: string): string[] {
  const words = query.split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return []
  const haystacks = spellings(fields.filter(Boolean).join(' '))
  return words.filter((word) => !spellings(word).some((spelling) => haystacks.some((haystack) => haystack.includes(spelling))))
}
