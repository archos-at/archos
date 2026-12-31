import { nameKey } from './query-syntax'

const SHORTEST_ANYWHERE = 3

/** What a typed name asks for: the text as it stands, or each of its words, in any order. */
export interface NameQuery {
  phrase: string
  words: string[]
}

export function nameQueryOf(text: string): NameQuery {
  const phrase = nameKey(text)
  return { phrase, words: phrase === '' ? [] : [...new Set(phrase.split(' '))] }
}

export type WordFit = 'whole' | 'start' | 'anywhere'

/** „EG“ is not two letters inside „Beleg“, and the „A“ of „Schnitt A“ is not the first letter of „Ansicht“. */
export const wordFit = (word: string): WordFit => (word.length === 1 ? 'whole' : word.length < SHORTEST_ANYWHERE ? 'start' : 'anywhere')

const WORD_CHARACTER = /[\p{L}\p{N}]/u

const holdsWord = (name: string, word: string): boolean => {
  const fit = wordFit(word)
  const edge = (at: number): boolean => at < 0 || at >= name.length || !WORD_CHARACTER.test(name[at])
  for (let at = name.indexOf(word); at !== -1; at = name.indexOf(word, at + 1)) {
    if (fit === 'anywhere' || (edge(at - 1) && (fit === 'start' || edge(at + word.length)))) return true
  }
  return false
}

const withoutAccents = (value: string): string => nameKey(value).normalize('NFD').replace(/\p{M}/gu, '')

export function namesHold(names: readonly string[], text: string): boolean {
  const { phrase, words } = nameQueryOf(withoutAccents(text))
  if (phrase === '') return false
  const keys = names.map(withoutAccents)
  if (keys.some((key) => key.includes(phrase))) return true
  return words.length > 1 && words.every((word) => keys.some((key) => holdsWord(key, word)))
}
