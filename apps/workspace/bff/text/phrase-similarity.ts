import { foldSearchText } from './operation-search'

const GRAM_LENGTHS = [3, 4] as const

type Vector = ReadonlyMap<string, number>

export type PhraseSimilarity = (query: string) => ReadonlyMap<string, readonly number[]>

function gramsOf(text: string): Map<string, number> {
  const grams = new Map<string, number>()
  for (const word of foldSearchText(text).split(/[^a-z0-9]+/).filter(Boolean)) {
    const padded = ` ${word} `
    for (const length of GRAM_LENGTHS) {
      for (let at = 0; at < Math.max(1, padded.length - length + 1); at += 1) {
        const gram = padded.slice(at, at + length)
        grams.set(gram, (grams.get(gram) ?? 0) + 1)
      }
    }
  }
  return grams
}

function unitVector(grams: ReadonlyMap<string, number>, rarity: (gram: string) => number): Vector {
  const weighted = [...grams].map(([gram, count]) => [gram, (1 + Math.log(count)) * rarity(gram)] as const)
  const length = Math.hypot(...weighted.map(([, weight]) => weight)) || 1
  return new Map(weighted.map(([gram, weight]) => [gram, weight / length]))
}

export function phraseSimilarity(phrases: Readonly<Record<string, readonly string[]>>): PhraseSimilarity {
  const said = Object.entries(phrases).flatMap(([key, texts]) => texts.map((text) => ({ key, grams: gramsOf(text) })))
  const holding = new Map<string, number>()
  for (const { grams } of said) for (const gram of grams.keys()) holding.set(gram, (holding.get(gram) ?? 0) + 1)
  const rarity = (gram: string) => Math.log((1 + said.length) / (1 + (holding.get(gram) ?? 0))) + 1

  const places = new Map<string, { phrase: number; weight: number }[]>()
  said.forEach(({ grams }, phrase) => {
    for (const [gram, weight] of unitVector(grams, rarity)) {
      const at = places.get(gram)
      if (at) at.push({ phrase, weight })
      else places.set(gram, [{ phrase, weight }])
    }
  })

  return (query) => {
    const similar = new Float64Array(said.length)
    for (const [gram, asked] of unitVector(gramsOf(query), rarity)) {
      for (const { phrase, weight } of places.get(gram) ?? []) similar[phrase] += asked * weight
    }
    const byKey = new Map<string, number[]>()
    similar.forEach((value, phrase) => {
      if (value === 0) return
      const { key } = said[phrase] as (typeof said)[number]
      const values = byKey.get(key)
      if (values) values.push(value)
      else byKey.set(key, [value])
    })
    for (const values of byKey.values()) values.sort((a, b) => b - a)
    return byKey
  }
}
