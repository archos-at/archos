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

export interface Mention {
  territoryId: string
  choice: string
  at: number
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

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function longestFirst(items: Iterable<string>): string[] {
  return [...new Set(items)].sort((a, b) => b.length - a.length)
}

function adjectivePattern(territory: Territory): RegExp | null {
  const forms = longestFirst(Object.keys(territory.adjectives).flatMap((stem) => territory.adjective_endings.map((ending) => folded(stem + ending))))
  const nouns = longestFirst(territory.adjective_nouns.map(folded))
  if (forms.length === 0 || nouns.length === 0) return null
  const form = forms.map(escaped).join('|')
  const noun = nouns.map((item) => (item.length > SHORT_NOUN ? escaped(item) : `${escaped(item)}(?![a-z0-9])`)).join('|')
  const joined = [...territory.adjective_joiners.map((word) => escaped(folded(word))), form].join('|')
  return new RegExp(`(?<![a-z0-9])(${form})(?=(?:\\s+(?:${joined})(?![a-z0-9]))*[\\s-]+(?:${noun}))`, 'g')
}

function mentionsIn(text: string, territory: Territory): Mention[] {
  const territoryOf = new Map(Object.entries(territory.names).map(([territoryId, name]) => [name, territoryId]))
  const named = new Map([...territory.choices.map((choice) => [folded(choice), choice] as const), ...Object.entries(territory.aliases).map(([alias, choice]) => [folded(alias), choice] as const)])
  const found: Mention[] = []
  const add = (choice: string, at: number, end: number, adjective: boolean) => {
    const territoryId = territoryOf.get(choice)
    if (territoryId) found.push({ territoryId, choice, at, end, adjective })
  }
  for (const [name, choice] of named) {
    for (const hit of text.matchAll(new RegExp(`(?<![a-z0-9])${escaped(name)}(?![a-z0-9])`, 'g'))) add(choice, hit.index, hit.index + name.length, false)
  }
  const stems = Object.entries(territory.adjectives).map(([stem, choice]) => [folded(stem), choice] as const)
  const adjective = adjectivePattern(territory)
  for (const hit of adjective ? text.matchAll(adjective) : []) {
    const stem = stems.filter(([item]) => hit[1]!.startsWith(item)).sort((a, b) => b[0].length - a[0].length)[0]
    if (stem) add(stem[1], hit.index, hit.index + hit[1]!.length, true)
  }
  return found.sort((a, b) => a.at - b.at)
}

function wordsBefore(text: string, at: number, words: readonly string[]): string | null {
  const before = text.slice(0, at).trimEnd()
  return longestFirst(words.map(folded)).find((word) => new RegExp(`(?<![a-z0-9])${escaped(word)}$`).test(before)) ?? null
}

function placed(text: string, mention: Mention, territory: Territory): boolean {
  if (mention.adjective) return false
  if (mention.at === 0 && /^\s*:/.test(text.slice(mention.end))) return true
  const placing = wordsBefore(text, mention.at, territory.placing_words)
  if (!placing) return false
  const rest = text.slice(0, mention.at).trimEnd()
  return wordsBefore(text, rest.length - placing.length, territory.comparing_words) === null
}

export function namedPlaces(question: string, sources: readonly ContextSource[], whole = false): NamedPlaces {
  const text = folded(question)
  const mentioned: Mention[] = []
  const placedIds = new Set<string>()
  for (const source of sources) {
    const parsed = sourceTerritorySchema.safeParse(source.config)
    if (!parsed.success || !text) continue
    for (const mention of mentionsIn(text, parsed.data.lookup.territory)) {
      mentioned.push(mention)
      if (whole || placed(text, mention, parsed.data.lookup.territory)) placedIds.add(mention.territoryId)
    }
  }
  const place = placedIds.size === 1 ? [...placedIds][0]! : null
  const unique = new Map(mentioned.map((mention) => [mention.territoryId, { territoryId: mention.territoryId, choice: mention.choice }]))
  return { place, mentioned: [...unique.values()] }
}
