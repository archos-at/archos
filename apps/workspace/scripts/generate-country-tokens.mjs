// ci/country_tokens.json as the tokens the skill folder validator checks a platform skill against (ADR-0206).

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
export const tokensPath = resolve(scriptDir, '../../../ci/country_tokens.json')
export const outPath = resolve(scriptDir, '../bff/skills/country-tokens.generated.ts')

const CASE_INSENSITIVE = '(?i)'

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function jsPattern(python) {
  const [source, flags] = python.startsWith(CASE_INSENSITIVE)
    ? [python.slice(CASE_INSENSITIVE.length), 'i']
    : [python, '']
  if (/\(\?[A-Za-z]/.test(source)) throw new Error(`A Python construct JavaScript cannot read: ${python}`)
  return { source, flags }
}

export function buildCountryTokens(data) {
  const hosts = []
  const patterns = []
  const words = []
  for (const [country, kinds] of Object.entries(data.countries)) {
    for (const [kind, entry] of Object.entries(kinds)) {
      for (const host of entry.hosts ?? []) hosts.push({ source: escapeRegExp(host.toLowerCase()), country, kind })
      for (const pattern of entry.patterns ?? []) patterns.push({ ...jsPattern(pattern), country, kind })
      for (const word of entry.words ?? []) words.push({ word: word.toLowerCase(), country, kind })
    }
  }
  return { hosts, patterns, words }
}

const WORD_CHAR = '[\\p{L}\\p{N}_-]'

export const hostSource = (escaped) => `(?<!${WORD_CHAR})(?:${WORD_CHAR}+\\.)*${escaped}(?!${WORD_CHAR}|\\.[\\p{L}\\p{N}_])`

const literal = (source, flags) => `/${source.replace(/(^|[^\\])\//g, '$1\\/')}/${flags}`

const matcherRows = (list) =>
  `[\n${list.map(({ pattern, country, kind }) => `  { pattern: ${pattern}, country: ${JSON.stringify(country)}, kind: ${JSON.stringify(kind)} },`).join('\n')}\n]`

const rows = (list) => `[\n${list.map((row) => `  ${JSON.stringify(row)},`).join('\n')}\n]`

export function renderCountryTokensModule(data) {
  const tokens = buildCountryTokens(data)
  return [
    '// AUTO-GENERATED from ci/country_tokens.json — do not edit; run `task generate`',
    '',
    `export const COUNTRY_HOSTS: readonly { pattern: RegExp; country: string; kind: string }[] = ${matcherRows(
      tokens.hosts.map(({ source, country, kind }) => ({ pattern: literal(hostSource(source), 'giu'), country, kind })),
    )}`,
    '',
    `export const COUNTRY_PATTERNS: readonly { pattern: RegExp; country: string; kind: string }[] = ${matcherRows(
      tokens.patterns.map(({ source, flags, country, kind }) => ({ pattern: literal(source, `${flags}g`), country, kind })),
    )}`,
    '',
    `export const COUNTRY_WORDS: readonly { word: string; country: string; kind: string }[] = ${rows(tokens.words)}`,
    '',
  ].join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(outPath, renderCountryTokensModule(JSON.parse(readFileSync(tokensPath, 'utf-8'))), 'utf-8')
  console.log(`Wrote the country tokens to ${outPath}`)
}
