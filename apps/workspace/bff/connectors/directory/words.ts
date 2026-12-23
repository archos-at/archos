import { getPublicSuffix } from 'tldts'
import { latinize } from '@/lib/text/latinize'

/** The words of a text as the directory compares them. Letters and digits only, so they stand in a tsvector or tsquery as they are. */
export const wordsOf = (text: string): string[] => latinize(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** A domain without the ending everybody shares, or a search for "ai" would find every .ai. */
export function domainWords(domain: string): string {
  const ending = getPublicSuffix(domain, { allowPrivateDomains: false })
  return ending ? domain.slice(0, -ending.length) : domain
}

/** What an entry is found by: its name (weight A) before what it says about itself. */
export function searchVector(named: string, said: string): string {
  const lexemes = [...wordsOf(named).map((word) => [word, 'A']), ...wordsOf(said).map((word) => [word, ''])]
  return lexemes.map(([word, weight], at) => `'${word}':${at + 1}${weight}`).join(' ')
}

export interface WordQueries {
  readonly named: string
  readonly anywhere: string
}

export function wordQueriesOf(query: string): WordQueries | null {
  const words = [...new Set(wordsOf(query))]
  if (words.length === 0) return null
  const beginning = words.some((word) => word.length > 1) ? '*' : ''
  const all = (match: string): string => words.map((word) => `'${word}'${match && `:${match}`}`).join(' & ')
  return { named: all(`${beginning}A`), anywhere: all(beginning) }
}
