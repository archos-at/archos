import { latinize } from './latinize'
import vocabulary from './operation-search-vocabulary.json'

export interface SearchableOperation {
  readonly name: string
  readonly summary: string
  readonly description: string
}

export const PREFIX_MATCH_MIN_LENGTH = 5

const TERMS: ReadonlyArray<readonly [string, readonly string[]]> = Object.entries(vocabulary.terms)

const PHRASES: ReadonlyArray<readonly [readonly string[], readonly string[]]> = Object.entries(vocabulary.phrases).map(
  ([phrase, meanings]) => [phrase.split(' '), meanings],
)

const INFLECTIONS: ReadonlySet<string> = new Set(vocabulary.inflections)

function isFormOf(word: string, term: string): boolean {
  if (term.length < PREFIX_MATCH_MIN_LENGTH) return word === term
  return word.startsWith(term) && INFLECTIONS.has(word.slice(term.length))
}

export function foldSearchText(text: string): string {
  return latinize(text).toLowerCase()
}

function meaningsOf(word: string): string[] {
  const found = new Set<string>()
  for (const [term, meanings] of TERMS) {
    if (isFormOf(word, term)) for (const meaning of meanings) found.add(meaning)
  }
  found.delete(word)
  return [...found]
}

export const COMPOUND_MIN_LENGTH = 10

export const MIN_WORD_LENGTH = 2

function compoundParts(word: string): string[] {
  if (word.length < COMPOUND_MIN_LENGTH) return []
  const found: { at: number; term: string }[] = []
  for (const [term] of TERMS) {
    if (term.length < PREFIX_MATCH_MIN_LENGTH) continue
    const at = word.indexOf(term)
    if (at >= 0) found.push({ at, term })
  }
  found.sort((a, b) => a.at - b.at || b.term.length - a.term.length)
  const parts: string[] = []
  let end = 0
  for (const { at, term } of found) {
    if (at < end) continue
    parts.push(term)
    end = at + term.length
  }
  return parts.length >= 2 ? parts : []
}

function takePhrases(words: readonly string[]): { rest: string[]; groups: string[][] } {
  const rest = [...words]
  const groups: string[][] = []
  for (const [phrase, meanings] of PHRASES) {
    for (let at = rest.findIndex((_, i) => phrase.every((word, k) => rest[i + k] === word)); at >= 0; ) {
      rest.splice(at, phrase.length)
      groups.push([...meanings])
      at = rest.findIndex((_, i) => phrase.every((word, k) => rest[i + k] === word))
    }
  }
  return { rest, groups }
}

export function searchWordGroups(query: string): string[][] {
  const all = foldSearchText(query)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 1)
  const { rest, groups: phrased } = takePhrases(all)
  const words = rest.filter((word) => word.length >= MIN_WORD_LENGTH)
  return [...phrased, ...words.flatMap((word) => {
    const parts = compoundParts(word)
    if (parts.length > 0) return parts.map((part) => [part, ...meaningsOf(part)])
    return [[word, ...meaningsOf(word)]]
  })]
}

export const STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'about', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for',
  'from', 'get', 'give', 'has', 'have', 'how', 'i', 'in', 'into', 'is', 'it', 'its', 'me', 'my', 'of', 'on', 'or',
  'our', 'please', 'show', 'some', 'tell', 'that', 'the', 'their', 'there', 'this', 'to', 'under', 'us', 'want',
  'was', 'we', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'you', 'your',
  'als', 'auf', 'aus', 'bei', 'bitte', 'das', 'dem', 'den', 'der', 'des', 'die', 'ein', 'eine', 'einem', 'einen', 'einer',
  'eines', 'es', 'fuer', 'gibt', 'hat', 'ich', 'im', 'ist', 'mir', 'mit', 'sagt', 'sind', 'und', 'unser', 'unsere',
  'diesem', 'diesen', 'dieser', 'dieses', 'er', 'ihre', 'ihren', 'ins', 'kann', 'mein', 'meine', 'meinem', 'meinen', 'meiner', 'nach', 'um',
  'auch', 'mal', 'noch', 'nur', 'viele', 'vieler', 'von', 'vom', 'war', 'was', 'wem', 'wen', 'welche', 'welcher', 'welches', 'wer', 'werden', 'wie', 'wir', 'wird', 'wurde',
  'zu', 'zum', 'zur',
])

export function stemSearchWord(word: string): string {
  if (word.length <= 4) return word
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.endsWith('ing') && word.length >= 6) return word.slice(0, -3)
  if (word.endsWith('ed') && word.length >= 5) return word.slice(0, -2)
  if (/(?:ss|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2)
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

function wordsOf(text: string): string[] {
  return foldSearchText(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= MIN_WORD_LENGTH)
}

export const WORD_PREFIX_MIN_LENGTH = 4

interface SoughtWord {
  readonly word: string
  readonly stem: string
}

function soughtWord(word: string): SoughtWord {
  return { word, stem: stemSearchWord(word) }
}

interface IndexedText {
  readonly tokens: ReadonlySet<string>
  readonly stems: ReadonlySet<string>
  readonly sortedTokens: readonly string[]
}

interface IndexedOperation {
  readonly name: IndexedText
  readonly summary: IndexedText
  readonly description: IndexedText
  readonly lead: SoughtWord | undefined
}

function matches(sought: SoughtWord, token: SoughtWord): boolean {
  if (sought.stem === token.stem) return true
  return sought.word.length >= WORD_PREFIX_MIN_LENGTH && token.word.startsWith(sought.word)
}

function indexText(words: readonly string[]): IndexedText {
  const tokens = new Set(words)
  return { tokens, stems: new Set([...tokens].map(stemSearchWord)), sortedTokens: [...tokens].sort() }
}

const INDEXED = new WeakMap<SearchableOperation, IndexedOperation>()

function indexOperation(op: SearchableOperation): IndexedOperation {
  const known = INDEXED.get(op)
  if (known) return known
  const summary = wordsOf(op.summary)
  const indexed = { name: indexText(wordsOf(op.name)), summary: indexText(summary), description: indexText(wordsOf(op.description)), lead: summary[0] === undefined ? undefined : soughtWord(summary[0]) }
  INDEXED.set(op, indexed)
  return indexed
}

function someStartsWith(sorted: readonly string[], prefix: string): boolean {
  let from = 0
  let to = sorted.length
  while (from < to) {
    const middle = (from + to) >>> 1
    if ((sorted[middle] as string) < prefix) from = middle + 1
    else to = middle
  }
  return sorted[from]?.startsWith(prefix) ?? false
}

function contains({ tokens, stems, sortedTokens }: IndexedText, { word, stem }: SoughtWord): boolean {
  if (tokens.has(word) || stems.has(stem)) return true
  return word.length >= WORD_PREFIX_MIN_LENGTH && someStartsWith(sortedTokens, word)
}

function rankedWordGroups(query: string): string[][] {
  const all = searchWordGroups(query)
  const meaningful = all.filter((group) => !STOPWORDS.has(group[0]))
  return meaningful.length > 0 ? meaningful : all
}

export function queryLineMatcher(query: string): (line: string) => boolean {
  const words = rankedWordGroups(query).flat().map(soughtWord)
  if (words.length === 0) return () => false
  return (line) => {
    const indexed = indexText(wordsOf(line))
    return words.some((word) => contains(indexed, word))
  }
}

export function nameCoverageOf(query: string): (name: string) => number {
  const groups = rankedWordGroups(query)
  return (name) => {
    const tokens = new Set(wordsOf(name))
    return groups.filter((group) => group.some((word) => tokens.has(word))).length
  }
}

export function saysNothingButANameOf(query: string): (name: string) => boolean {
  const asked = new Set(wordsOf(query).filter((word) => !STOPWORDS.has(word)).map(stemSearchWord))
  return (name) => {
    const named = new Set(wordsOf(name).map(stemSearchWord))
    return asked.size > 1 && asked.size === named.size && [...asked].every((word) => named.has(word))
  }
}

export function objectsNoOperationKnows(query: string, corpus: readonly SearchableOperation[]): string[] {
  const operations = corpus.map(indexOperation)
  const actions = new Set(operations.flatMap(({ lead }) => (lead === undefined ? [] : [lead.stem])))
  const named = (sought: SoughtWord) => operations.some(({ name, summary }) => contains(name, sought) || contains(summary, sought))
  const mentioned = (sought: SoughtWord) => operations.some(({ description }) => contains(description, sought))
  const groups = rankedWordGroups(query).map((group) => group.map(soughtWord))
  const isAsked = (group: readonly SoughtWord[], place: number) => (place === 0 || place === groups.length - 1) && group.some(({ stem }) => actions.has(stem))
  const objects = groups.filter((group, place) => !isAsked(group, place))
  const unknown = objects.filter((group) => !group.some((sought) => named(sought) || mentioned(sought)))
  return objects.some((group) => group.some(named)) ? [] : unknown.flatMap(([first]) => (first === undefined ? [] : [first.word]))
}

type OperationScorer = (op: SearchableOperation) => number

function placesOfWords(): (op: IndexedOperation, sought: SoughtWord) => number {
  const known = new Map<IndexedOperation, Map<string, number>>()
  return (op, sought) => {
    let places = known.get(op)
    if (!places) known.set(op, (places = new Map()))
    let place = places.get(sought.word)
    if (place === undefined) {
      place = (contains(op.name, sought) ? 3 : 0) + (contains(op.summary, sought) ? 2 : 0) + (contains(op.description, sought) ? 1 : 0)
      places.set(sought.word, place)
    }
    return place
  }
}

export function operationScorers(query: string): (corpus: readonly SearchableOperation[]) => OperationScorer {
  const groups = rankedWordGroups(query).map((group) => group.map(soughtWord))
  const listsAll = query.trim() === ''
  const placeOf = placesOfWords()
  return (corpus) => {
    const operations = corpus.map(indexOperation)
    const rarities = new Map<string, number>()
    const rarityOf = (sought: SoughtWord): number => {
      if (operations.length === 0) return 1
      const known = rarities.get(sought.word)
      if (known !== undefined) return known
      const holding = operations.filter((op) => placeOf(op, sought) > 0).length
      const rarity = Math.log(1 + operations.length / (1 + holding))
      rarities.set(sought.word, rarity)
      return rarity
    }
    return (op) => {
      if (groups.length === 0) return listsAll ? 1 : 0
      const indexed = indexOperation(op)
      const { lead } = indexed
      const leads = (sought: SoughtWord) => (lead !== undefined && matches(sought, lead) ? 1 : 0)
      let total = 0
      let matched = 0
      for (const group of groups) {
        const score = Math.max(...group.map((sought) => (placeOf(indexed, sought) + leads(sought)) * rarityOf(sought)))
        if (score > 0) matched += 1
        total += score
      }
      return Math.round(total * (matched / groups.length) * 1e6) / 1e6
    }
  }
}

export function operationScorer(query: string, corpus: readonly SearchableOperation[] = []): OperationScorer {
  return operationScorers(query)(corpus)
}
