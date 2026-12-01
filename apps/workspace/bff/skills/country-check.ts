import { COUNTRY_HOSTS, COUNTRY_PATTERNS, COUNTRY_WORDS } from './country-tokens.generated'

export type CountryHit = { country: string; kind: string; text: string }

const LETTER_CLASS = '[\\p{L}\\p{Nl}\\p{No}]'
const LETTER = new RegExp(LETTER_CLASS, 'u')
const RUN = new RegExp(`${LETTER_CLASS}+`, 'gu')
const WORD = /[A-ZÄÖÜ]+(?![a-zäöüß])|[A-ZÄÖÜ]?[a-zäöüß]+/g
const WORD_CHAR = '[\\p{L}\\p{N}_-]'

type Matcher = { pattern: RegExp; country: string; kind: string }

const HOSTS: readonly Matcher[] = COUNTRY_HOSTS.map(({ source, country, kind }) => ({
  country,
  kind,
  pattern: new RegExp(`(?<!${WORD_CHAR})(?:${WORD_CHAR}+\\.)*${source}(?!${WORD_CHAR}|\\.[\\p{L}\\p{N}_])`, 'giu'),
}))

const PATTERNS: readonly Matcher[] = COUNTRY_PATTERNS.map(({ source, flags, country, kind }) => ({
  pattern: new RegExp(source, `${flags}g`),
  country,
  kind,
}))

const WORDS = new Map<string, { country: string; kind: string }>()
const PREFIXES: { prefix: string; country: string; kind: string }[] = []
for (const { word, country, kind } of COUNTRY_WORDS) {
  if (word.endsWith('*')) PREFIXES.push({ prefix: word.slice(0, -1), country, kind })
  else WORDS.set(word, { country, kind })
}
const STEMS = [...new Set([...WORDS.keys(), ...PREFIXES.map(({ prefix }) => prefix)])].sort()

function namedWord(word: string): { country: string; kind: string } | undefined {
  const lowered = word.toLowerCase()
  return WORDS.get(lowered) ?? PREFIXES.find(({ prefix }) => lowered.startsWith(prefix))
}

function runs(text: string): string[] {
  const lowered = text.toLowerCase()
  if (lowered.length !== text.length) {
    return [...text.matchAll(RUN)].map((match) => match[0]).filter((run) => STEMS.some((stem) => run.toLowerCase().includes(stem)))
  }
  const spans = new Map<number, number>()
  for (const stem of STEMS) {
    let at = lowered.indexOf(stem)
    while (at !== -1) {
      let start = at
      let end = at + stem.length
      while (start > 0 && LETTER.test(text[start - 1]!)) start -= 1
      while (end < text.length && LETTER.test(text[end]!)) end += 1
      spans.set(start, end)
      at = lowered.indexOf(stem, end)
    }
  }
  return [...spans.entries()].sort(([left], [right]) => left - right).map(([start, end]) => text.slice(start, end))
}

export function countryHits(source: string): CountryHit[] {
  const found: CountryHit[] = []
  let text = source
  const matchers = [...HOSTS, ...PATTERNS]
  for (const { pattern, country, kind } of matchers) {
    const matches = [...text.matchAll(pattern)].map((match) => match[0])
    if (matches.length === 0) continue
    found.push(...matches.map((match) => ({ country, kind, text: match })))
    text = text.replace(pattern, ' ')
  }
  for (const run of runs(text)) {
    for (const word of run.match(WORD) ?? []) {
      const named = namedWord(word)
      if (named) found.push({ ...named, text: word })
    }
  }
  return found
}
