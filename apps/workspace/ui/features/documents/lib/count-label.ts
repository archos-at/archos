import { SYMBOL_KINDS } from '@/lib/drawing-tape/wire'

export type CountKind = (typeof SYMBOL_KINDS)[number]

export const isCountKind = (value: string | null | undefined): value is CountKind =>
  typeof value === 'string' && (SYMBOL_KINDS as readonly string[]).includes(value)

export function sentenceCase(words: string, locale: string): string {
  const said = words.trim().replace(/\s+/g, ' ')
  return said ? said.charAt(0).toLocaleUpperCase(locale) + said.slice(1) : said
}

export interface CountSubject {
  kind: CountKind | null
  words: string | null
}

export function countSubject({ kind, lookedFor, asked }: { kind: CountKind | null; lookedFor: string | null; asked: string | null }): CountSubject {
  if (kind && kind !== 'other') return { kind, words: null }
  if (isCountKind(asked) && asked !== 'other') return { kind: asked, words: null }
  const words = (isCountKind(lookedFor) ? null : lookedFor) ?? (isCountKind(asked) ? null : asked)
  return words ? { kind: null, words } : { kind, words: null }
}
