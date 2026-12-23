import { phraseSimilarity, type PhraseSimilarity } from '@/lib/text/phrase-similarity'
import { BACKEND_OPERATIONS } from './backend-operations'
import { DOOR_OPERATIONS } from './catalog'
import { isMerged } from './operation'
import phrases from './search-phrases.json'
import { variantKey } from './variants'

type PhrasesByLanguage = Readonly<Record<string, readonly string[]>>

const PHRASES: Readonly<Record<string, PhrasesByLanguage>> = phrases

const NEXT_PHRASES = 2
const NEXT_PHRASES_WEIGHT = 0.3

let similarity: PhraseSimilarity | undefined

export function phrasesOf(value: string): readonly string[] {
  return Object.values(PHRASES[value] ?? {}).flat()
}

export function summariesOfValues(): [value: string, summary: string][] {
  const catalog = DOOR_OPERATIONS.flatMap((op): [string, string][] =>
    isMerged(op) ? Object.entries(op.variants).map(([value, route]) => [variantKey(op.name, value), route.summary]) : [[op.name, op.summary]],
  )
  return [...catalog, ...BACKEND_OPERATIONS.map((op): [string, string] => [op.name, op.summary])]
}

function similarPhrases(query: string): ReadonlyMap<string, readonly number[]> {
  similarity ??= phraseSimilarity(Object.fromEntries(summariesOfValues().map(([value, summary]) => [value, [summary, ...phrasesOf(value)]])))
  return similarity(query)
}

export interface AskedLikeness {
  readonly closest: (values: readonly string[]) => string | undefined
  readonly nearest: (values: readonly string[]) => number
  readonly of: (values: readonly string[]) => number
}

export function askedLikeness(query: string): AskedLikeness {
  const similar = similarPhrases(query)
  const bestOf = (value: string) => similar.get(value)?.[0] ?? 0
  const nearest = (values: readonly string[]) => Math.max(0, ...values.map(bestOf))
  return {
    nearest,
    closest: (values) => values.filter((value) => bestOf(value) > 0).sort((a, b) => bestOf(b) - bestOf(a))[0],
    of: (values) => {
      const [best = 0, ...others] = values.flatMap((value) => similar.get(value) ?? []).sort((a, b) => b - a)
      return best + NEXT_PHRASES_WEIGHT * others.slice(0, NEXT_PHRASES).reduce((sum, value) => sum + value, 0)
    },
  }
}
