import { z } from 'zod'
import { PLACE_WORDS } from './place-words.generated'
import type { ContextSource } from './wire'

const territorySchema = z.object({
  names: z.record(z.string(), z.string()),
  choices: z.array(z.string()).default([]),
  aliases: z.record(z.string(), z.string()).default({}),
})

type Territory = z.infer<typeof territorySchema>

const sourceTerritorySchema = z.object({ lookup: z.object({ territory: territorySchema }) })

const WORD = /[\p{L}\p{N}]+/gu
const SHORT_NOUN = 5
const COMPANY_REACH = 3

interface Mention {
  choice: string
  index: number
  end: number
  adjective: boolean
}

interface Placed extends Mention {
  compared: boolean
}

interface Read {
  folded: string
  words: string[]
  spans: [number, number][]
  raw: string[]
}

interface Place {
  territoryId: string
  choice: string
}

export interface NamedPlaces {
  place: string | null
  mentioned: Place[]
  asked: Place[]
}

function folded(text: string): string {
  return text.toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
}

function wordsOf(text: string): string[] {
  return [...folded(text).matchAll(WORD)].map((hit) => hit[0])
}

function readOf(text: string): Read {
  const lowered = folded(text)
  const hits = [...lowered.matchAll(WORD)]
  const raw = [...text.matchAll(WORD)].map((hit) => hit[0])
  return { folded: lowered, words: hits.map((hit) => hit[0]), spans: hits.map((hit) => [hit.index, hit.index + hit[0].length]), raw }
}

function byLength(a: readonly string[], b: readonly string[]): number {
  return b.length - a.length || b.join(' ').length - a.join(' ').length
}

function phrases(items: readonly string[]): string[][] {
  return items.map(wordsOf).filter((phrase) => phrase.length > 0).sort(byLength)
}

function startsAt(words: readonly string[], index: number, phrase: readonly string[]): boolean {
  return index >= 0 && phrase.every((word, offset) => words[index + offset] === word)
}

function endsBefore(words: readonly string[], index: number, items: readonly string[][]): string[] | undefined {
  return items.find((phrase) => startsAt(words, index - phrase.length, phrase))
}

function adjectiveForms(): Map<string, string> {
  const stems = Object.entries(PLACE_WORDS.adjectives).sort(([a], [b]) => a.length - b.length)
  return new Map(stems.flatMap(([stem, choice]) => PLACE_WORDS.adjective_endings.map((ending) => [folded(stem + ending), choice] as const)))
}

function namesOf(territory: Territory, forms: ReadonlyMap<string, string>): { words: string[]; choice: string; short: boolean }[] {
  const aliases = Object.entries(territory.aliases).filter(([alias]) => !forms.has(folded(alias)))
  const choices = new Set(territory.choices)
  const shorts = Object.entries(PLACE_WORDS.short_forms).filter(([, choice]) => choices.has(choice))
  const named = [
    ...territory.choices.map((choice) => [choice, choice, false] as const),
    ...aliases.map(([name, choice]) => [name, choice, false] as const),
    ...shorts.map(([name, choice]) => [name, choice, true] as const),
  ]
  return named
    .map(([name, choice, short]) => ({ words: wordsOf(name), choice, short }))
    .filter((item) => item.words.length > 0)
    .sort((a, b) => byLength(a.words, b.words))
}

function beforeNoun(words: readonly string[], index: number, forms: ReadonlyMap<string, string>): boolean {
  const joiners = new Set<string>(PLACE_WORDS.adjective_joiners.map(folded))
  const nouns = PLACE_WORDS.adjective_nouns.map(folded)
  let following = index + 1
  while (following < words.length && (joiners.has(words[following]!) || forms.has(words[following]!))) following += 1
  const word = words[following] ?? ''
  return nouns.some((noun) => word === noun || (noun.length > SHORT_NOUN && word.startsWith(noun)))
}

function knownWords(): Set<string> {
  const groups: readonly (readonly string[])[] = [
    PLACE_WORDS.adjective_nouns,
    PLACE_WORDS.adjective_joiners,
    PLACE_WORDS.article_words,
    PLACE_WORDS.list_words,
    PLACE_WORDS.placing_words,
    PLACE_WORDS.comparing_words,
  ]
  return new Set(groups.flatMap((group) => group.flatMap((item) => wordsOf(item))).map(folded))
}

function shortBeforeName(read: Read, end: number, known: ReadonlySet<string>): boolean {
  if (end >= read.words.length || end >= read.raw.length) return false
  const gap = read.folded.slice(read.spans[end - 1]![1], read.spans[end]![0])
  if (!gap.includes('.')) return false
  const raw = read.raw[end] ?? ''
  if (!/^\p{Lu}/u.test(raw)) return false
  return !known.has(read.words[end]!)
}

function plainGap(read: Read, end: number, at: number): boolean {
  const plain = new Set<string>([...PLACE_WORDS.list_words, ...PLACE_WORDS.placing_words, ...PLACE_WORDS.article_words].map(folded))
  if (read.words.slice(end, at).some((word) => /\d/.test(word) || plain.has(word))) return false
  return [...Array(at - end + 1).keys()].every((offset) => !read.folded.slice(read.spans[end + offset - 1]![1], read.spans[end + offset]![0]).replace(/[\s\-–—&().]/g, ''))
}

function firm(read: Read, end: number): boolean {
  const forms = phrases(PLACE_WORDS.company_words)
  for (let at = end; at < Math.min(end + COMPANY_REACH, read.words.length); at += 1) {
    if (forms.some((form) => startsAt(read.words, at, form))) return plainGap(read, end, at)
  }
  return false
}

function found(read: Read, territory: Territory): Mention[] {
  const forms = adjectiveForms()
  const names = namesOf(territory, forms)
  const known = knownWords()
  const mentions: Mention[] = []
  let index = 0
  while (index < read.words.length) {
    const name = names.find((item) => startsAt(read.words, index, item.words))
    if (name && !(name.short && shortBeforeName(read, index + name.words.length, known))) {
      const end = index + name.words.length
      if (!firm(read, end)) mentions.push({ choice: name.choice, index, end, adjective: false })
      index = end
      continue
    }
    const choice = forms.get(read.words[index]!)
    if (choice && beforeNoun(read.words, index, forms)) mentions.push({ choice, index, end: index + 1, adjective: true })
    index += 1
  }
  return mentions
}

function afterModifiers(read: Read, index: number): number {
  const articles = new Set<string>([...PLACE_WORDS.article_words, ...PLACE_WORDS.comparing_modifiers].map(folded))
  const placing = phrases(PLACE_WORDS.placing_words)
  let at = index
  let changed = true
  while (at > 0 && changed) {
    changed = false
    while (at > 0 && articles.has(read.words[at - 1]!)) {
      at -= 1
      changed = true
    }
    const phrase = endsBefore(read.words, at, placing)
    if (phrase) {
      at -= phrase.length
      changed = true
    }
  }
  return at
}

function comparedHere(read: Read, index: number): boolean {
  return endsBefore(read.words, afterModifiers(read, index), phrases(PLACE_WORDS.comparing_words)) !== undefined
}

function listPeriod(gap: string, at: number, joining: ReadonlySet<string>): boolean {
  const word = gap.slice(0, at).match(/[a-zäöüß]+$/)?.[0]
  return word !== undefined && joining.has(word)
}

function sentenceBreaks(gap: string, joining: ReadonlySet<string>): boolean {
  for (const match of gap.matchAll(/[.!?;:\n\r]/g)) {
    const at = match.index ?? 0
    if (match[0] !== '.' || !listPeriod(gap, at, joining)) return true
  }
  return false
}

function joined(read: Read, previous: Mention, mention: Mention): boolean {
  const gap = read.folded.slice(read.spans[previous.end - 1]![1], read.spans[mention.index]![0])
  const joining = new Set<string>(PLACE_WORDS.list_words.map(folded))
  if (sentenceBreaks(gap, joining)) return false
  const between = read.words.slice(previous.end, mention.index)
  if (between.length === 0) return true
  const allowed = new Set<string>([...PLACE_WORDS.article_words, ...PLACE_WORDS.adjective_nouns].map(folded))
  for (const phrase of PLACE_WORDS.placing_words) for (const word of wordsOf(phrase)) allowed.add(folded(word))
  return between.every((word) => joining.has(word) || allowed.has(word)) && between.some((word) => joining.has(word))
}

function groupsOf(read: Read, names: readonly Mention[]): Mention[][] {
  const groups: Mention[][] = []
  for (const mention of names) {
    const last = groups.at(-1)
    if (last && joined(read, last.at(-1)!, mention)) last.push(mention)
    else groups.push([mention])
  }
  return groups
}

function withComparisons(read: Read, mentions: readonly Mention[]): Placed[] {
  const groups = groupsOf(read, mentions)
  const compared = new Set(groups.filter((group) => group.some((mention) => comparedHere(read, mention.index))).flat().map((mention) => mention.index))
  return mentions.map((mention) => ({ ...mention, compared: compared.has(mention.index) }))
}

export function namedPlaces(question: string, sources: readonly ContextSource[], whole = false): NamedPlaces {
  const read = readOf(question)
  const mentioned = new Map<string, string>()
  const asked = new Map<string, string>()
  for (const source of sources) {
    const parsed = sourceTerritorySchema.safeParse(source.config)
    if (!parsed.success) continue
    const territoryOf = new Map(Object.entries(parsed.data.lookup.territory.names).map(([territoryId, name]) => [name, territoryId]))
    for (const mention of withComparisons(read, found(read, parsed.data.lookup.territory))) {
      const territoryId = territoryOf.get(mention.choice)
      if (!territoryId) continue
      mentioned.set(territoryId, mention.choice)
      if (whole || !mention.compared) asked.set(territoryId, mention.choice)
    }
  }
  const place = asked.size === 1 ? [...asked.keys()][0]! : null
  const listed = (places: Map<string, string>) => [...places].map(([territoryId, choice]) => ({ territoryId, choice }))
  return { place, mentioned: listed(mentioned), asked: listed(asked) }
}
