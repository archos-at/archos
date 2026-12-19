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
const TOWN_REACH = 3

interface Mention {
  choice: string
  index: number
  end: number
  adjective: boolean
}

interface Read {
  folded: string
  words: string[]
  spans: [number, number][]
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
  return { folded: lowered, words: hits.map((hit) => hit[0]), spans: hits.map((hit) => [hit.index, hit.index + hit[0].length]) }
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

function namesOf(territory: Territory, forms: ReadonlyMap<string, string>): { words: string[]; choice: string }[] {
  const aliases = Object.entries(territory.aliases).filter(([alias]) => !forms.has(folded(alias)))
  const named = [...territory.choices.map((choice) => [choice, choice] as const), ...aliases].map(([name, choice]) => ({ words: wordsOf(name), choice }))
  return named.filter((item) => item.words.length > 0).sort((a, b) => byLength(a.words, b.words))
}

function beforeNoun(words: readonly string[], index: number, forms: ReadonlyMap<string, string>): boolean {
  const joiners = new Set<string>(PLACE_WORDS.adjective_joiners.map(folded))
  const nouns = PLACE_WORDS.adjective_nouns.map(folded)
  let following = index + 1
  while (following < words.length && (joiners.has(words[following]!) || forms.has(words[following]!))) following += 1
  const word = words[following] ?? ''
  return nouns.some((noun) => word === noun || (noun.length > SHORT_NOUN && word.startsWith(noun)))
}

function firm(words: readonly string[], end: number): boolean {
  const offsets = [...Array(COMPANY_REACH).keys()]
  return phrases(PLACE_WORDS.company_words).some((phrase) => offsets.some((offset) => startsAt(words, end + offset, phrase)))
}

function found(read: Read, territory: Territory): Mention[] {
  const forms = adjectiveForms()
  const names = namesOf(territory, forms)
  const mentions: Mention[] = []
  let index = 0
  while (index < read.words.length) {
    const name = names.find((item) => startsAt(read.words, index, item.words))
    if (name) {
      const end = index + name.words.length
      if (!firm(read.words, end)) mentions.push({ choice: name.choice, index, end, adjective: false })
      index = end
      continue
    }
    const choice = forms.get(read.words[index]!)
    if (choice && beforeNoun(read.words, index, forms)) mentions.push({ choice, index, end: index + 1, adjective: true })
    index += 1
  }
  return mentions
}

function askedHere(read: Read, index: number): boolean {
  const placing = endsBefore(read.words, index, phrases(PLACE_WORDS.placing_words))
  return placing !== undefined && endsBefore(read.words, index - placing.length, phrases(PLACE_WORDS.comparing_words)) === undefined
}

function afterTown(read: Read, index: number, taken: ReadonlySet<number>): boolean {
  if (index === 0 || read.folded.slice(read.spans[index - 1]![1], read.spans[index]![0]).trim() !== ',') return false
  for (let start = Math.max(index - TOWN_REACH, 1); start < index; start += 1) {
    const between = [...Array(index - start).keys()].map((offset) => start + offset)
    if (askedHere(read, start) && !between.some((at) => taken.has(at))) return true
  }
  return false
}

function groupsOf(read: Read, names: readonly Mention[]): Mention[][] {
  const joining = new Set<string>(PLACE_WORDS.list_words.map(folded))
  const groups: Mention[][] = []
  for (const mention of names) {
    const last = groups.at(-1)
    if (last && read.words.slice(last.at(-1)!.end, mention.index).every((word) => joining.has(word))) last.push(mention)
    else groups.push([mention])
  }
  return groups
}

function groupPlaced(read: Read, group: readonly Mention[], taken: ReadonlySet<number>): boolean {
  if (group[0]!.index === 0 && read.folded.slice(read.spans[group.at(-1)!.end - 1]![1]).trimStart().startsWith(':')) return true
  return group.some((mention) => askedHere(read, mention.index) || afterTown(read, mention.index, taken))
}

function placedIn(read: Read, mentions: readonly Mention[]): Set<number> {
  const names = mentions.filter((mention) => !mention.adjective)
  const taken = new Set(names.flatMap((mention) => [...Array(mention.end - mention.index).keys()].map((offset) => mention.index + offset)))
  return new Set(groupsOf(read, names).filter((group) => groupPlaced(read, group, taken)).flatMap((group) => group.map((mention) => mention.index)))
}

export function namedPlaces(question: string, sources: readonly ContextSource[], whole = false): NamedPlaces {
  const read = readOf(question)
  const mentioned = new Map<string, string>()
  const asked = new Map<string, string>()
  for (const source of sources) {
    const parsed = sourceTerritorySchema.safeParse(source.config)
    if (!parsed.success) continue
    const territoryOf = new Map(Object.entries(parsed.data.lookup.territory.names).map(([territoryId, name]) => [name, territoryId]))
    const mentions = found(read, parsed.data.lookup.territory)
    const placed = placedIn(read, mentions)
    for (const mention of mentions) {
      const territoryId = territoryOf.get(mention.choice)
      if (!territoryId) continue
      mentioned.set(territoryId, mention.choice)
      if (whole || placed.has(mention.index)) asked.set(territoryId, mention.choice)
    }
  }
  const place = asked.size === 1 && mentioned.size === 1 ? [...asked.keys()][0]! : null
  const listed = (places: Map<string, string>) => [...places].map(([territoryId, choice]) => ({ territoryId, choice }))
  return { place, mentioned: listed(mentioned), asked: listed(asked) }
}
