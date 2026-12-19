import { z } from 'zod'
import type { ContextSource } from './wire'

const territorySchema = z.object({
  names: z.record(z.string(), z.string()),
  choices: z.array(z.string()).default([]),
  aliases: z.record(z.string(), z.string()).default({}),
  adjectives: z.record(z.string(), z.string()).default({}),
  adjective_endings: z.array(z.string()).default(['']),
  adjective_nouns: z.array(z.string()).default([]),
  adjective_joiners: z.array(z.string()).default([]),
  placing_words: z.array(z.string()).default([]),
  comparing_words: z.array(z.string()).default([]),
})

type Territory = z.infer<typeof territorySchema>

const sourceTerritorySchema = z.object({ lookup: z.object({ territory: territorySchema }) })

const SHORT_NOUN = 5
const WORD = /[\p{L}\p{N}]+/gu

interface Token {
  word: string
  at: number
  end: number
}

export interface Mention {
  territoryId: string
  choice: string
  index: number
  end: number
  adjective: boolean
}

export interface NamedPlaces {
  place: string | null
  mentioned: { territoryId: string; choice: string }[]
}

function folded(text: string): string {
  return text.toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
}

function tokensOf(text: string): Token[] {
  return [...text.matchAll(WORD)].map((hit) => ({ word: hit[0], at: hit.index, end: hit.index + hit[0].length }))
}

function phrase(text: string): string[] {
  return tokensOf(folded(text)).map((token) => token.word)
}

function longestFirst<T>(items: T[], words: (item: T) => readonly string[]): T[] {
  return items.filter((item) => words(item).length > 0).sort((a, b) => words(b).length - words(a).length || words(b).join(' ').length - words(a).join(' ').length)
}

function startsAt(tokens: readonly Token[], index: number, words: readonly string[]): boolean {
  return words.every((word, offset) => tokens[index + offset]?.word === word)
}

function endsBefore(tokens: readonly Token[], index: number, words: readonly string[]): boolean {
  return index - words.length >= 0 && startsAt(tokens, index - words.length, words)
}

function isNoun(word: string, nouns: readonly string[]): boolean {
  return nouns.some((noun) => word === noun || (noun.length > SHORT_NOUN && word.startsWith(noun)))
}

function adjectiveForms(territory: Territory): Map<string, string> {
  const stems = Object.entries(territory.adjectives).sort(([a], [b]) => a.length - b.length)
  return new Map(stems.flatMap(([stem, choice]) => territory.adjective_endings.map((ending) => [folded(stem + ending), choice] as const)))
}

function beforeNoun(tokens: readonly Token[], index: number, forms: ReadonlyMap<string, string>, joiners: ReadonlySet<string>, nouns: readonly string[]): boolean {
  let next = index + 1
  while (tokens[next] && (joiners.has(tokens[next]!.word) || forms.has(tokens[next]!.word))) next += 1
  return tokens[next] !== undefined && isNoun(tokens[next]!.word, nouns)
}

function mentionsIn(tokens: readonly Token[], territory: Territory): Mention[] {
  const territoryOf = new Map(Object.entries(territory.names).map(([territoryId, name]) => [name, territoryId]))
  const names = [...territory.choices.map((choice) => [choice, choice] as const), ...Object.entries(territory.aliases)]
  const named = longestFirst(names.map(([name, choice]) => ({ words: phrase(name), choice })), (item) => item.words)
  const forms = adjectiveForms(territory)
  const joiners = new Set(territory.adjective_joiners.map(folded))
  const nouns = territory.adjective_nouns.map(folded)
  const found: Mention[] = []
  const add = (choice: string, index: number, count: number, adjective: boolean) => {
    const territoryId = territoryOf.get(choice)
    if (territoryId) found.push({ territoryId, choice, index, end: tokens[index + count - 1]!.end, adjective })
  }
  for (let index = 0; index < tokens.length; index += 1) {
    const name = named.find((item) => startsAt(tokens, index, item.words))
    if (name) {
      add(name.choice, index, name.words.length, false)
      index += name.words.length - 1
      continue
    }
    const choice = forms.get(tokens[index]!.word)
    if (choice && nouns.length > 0 && beforeNoun(tokens, index, forms, joiners, nouns)) add(choice, index, 1, true)
  }
  return found
}

function placed(text: string, tokens: readonly Token[], mention: Mention, territory: Territory): boolean {
  if (mention.adjective) return false
  if (mention.index === 0 && text.slice(mention.end).trimStart().startsWith(':')) return true
  const placing = longestFirst(territory.placing_words.map(phrase), (words) => words).find((words) => endsBefore(tokens, mention.index, words))
  if (!placing) return false
  return !territory.comparing_words.map(phrase).some((words) => words.length > 0 && endsBefore(tokens, mention.index - placing.length, words))
}

export function namedPlaces(question: string, sources: readonly ContextSource[], whole = false): NamedPlaces {
  const text = folded(question)
  const mentioned: Mention[] = []
  const placedIds = new Set<string>()
  for (const source of sources) {
    const parsed = sourceTerritorySchema.safeParse(source.config)
    if (!parsed.success || !text) continue
    const tokens = tokensOf(text)
    for (const mention of mentionsIn(tokens, parsed.data.lookup.territory)) {
      mentioned.push(mention)
      if (whole || placed(text, tokens, mention, parsed.data.lookup.territory)) placedIds.add(mention.territoryId)
    }
  }
  const place = placedIds.size === 1 ? [...placedIds][0]! : null
  const unique = new Map(mentioned.map((mention) => [mention.territoryId, { territoryId: mention.territoryId, choice: mention.choice }]))
  return { place, mentioned: [...unique.values()] }
}
