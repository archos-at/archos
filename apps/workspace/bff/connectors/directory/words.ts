import { domainToASCII, domainToUnicode } from 'node:url'
import { getPublicSuffix, parse } from 'tldts'
import { latinize } from '@/lib/text/latinize'

export const PUBLIC_SUFFIXES = { allowPrivateDomains: true }

/** The words of a text as the directory compares them. Letters and digits only, so they stand in a tsvector or tsquery as they are. */
export const wordsOf = (text: string): string[] => latinize(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

export const inOneWord = (text: string): string => wordsOf(text).join('')

/** A domain without the ending everybody shares, or a search for "ai" would find every .ai. */
export function nameOfDomain(domain: string): string {
  const written = domainToUnicode(domain) || domain
  const ending = getPublicSuffix(written, PUBLIC_SUFFIXES)
  return ending ? written.slice(0, -ending.length - 1) : written
}

const LETTERS_NOBODY_CONFUSES = /^[a-z0-9.\-ß-öø-ÿ]+$/

export function readableDomain(domain: string): string {
  const written = domainToUnicode(domain)
  return LETTERS_NOBODY_CONFUSES.test(written) ? written : domain
}

/** What an entry is found by: its names (weight A) before what it says about itself. */
export function searchVector(names: readonly string[], said: string): string {
  const named = names.map(wordsOf).flatMap((words) => (words.length > 1 ? [...words, words.join('')] : words))
  const lexemes = [...named.map((word) => [word, 'A']), ...wordsOf(said).map((word) => [word, ''])]
  return lexemes.map(([word, weight], at) => `'${word}':${at + 1}${weight}`).join(' ')
}

export interface Wanted {
  readonly domains: readonly string[]
  readonly label: string
  readonly words: { readonly named: string; readonly anywhere: string }
}

function allOrInOneWord(words: readonly string[], match: string): string {
  const lexeme = (word: string): string => `'${word}'${match && `:${match}`}`
  const all = [...new Set(words)].map(lexeme).join(' & ')
  return words.length > 1 ? `(${all}) | ${lexeme(words.join(''))}` : all
}

function domainsTyped(query: string): string[] {
  const { hostname, domain, isIcann, isPrivate } = parse(query, PUBLIC_SUFFIXES)
  if (!hostname || !domain || !(isIcann || isPrivate)) return []
  const labels = domainToASCII(hostname).split('.')
  return labels.map((_, at) => labels.slice(at).join('.')).filter((host) => host.length >= domainToASCII(domain).length)
}

export function wantedBy(query: string): Wanted | null {
  const domains = domainsTyped(query)
  const domain = domains.at(-1)
  const words = wordsOf(domain ? nameOfDomain(domain) : query)
  if (words.length === 0) return null
  const beginning = !domain && words.some((word) => word.length > 1) ? '*' : ''
  const named = allOrInOneWord(words, `${beginning}A`)
  return { domains, label: words.join(''), words: { named, anywhere: domain ? named : allOrInOneWord(words, beginning) } }
}
