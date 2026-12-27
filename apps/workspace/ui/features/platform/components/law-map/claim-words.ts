import type { Translator } from '@/i18n'
import { KNOWLEDGE_WORK_KINDS, LICENCE_CLASSES } from '@/lib/base-knowledge/wire/vocab'

const KIND_WORDS: ReadonlySet<string> = new Set([...KNOWLEDGE_WORK_KINDS, 'union', 'country', 'state', 'district', 'municipality', 'city_district'])
const FUNCTION_WORDS: ReadonlySet<string> = new Set(['building_permit', 'heritage', 'fire'])
const LICENCE_WORDS: ReadonlySet<string> = new Set(LICENCE_CLASSES)

const VOCABULARY: Readonly<Record<string, { words: ReadonlySet<string>; key: string }>> = {
  kind: { words: KIND_WORDS, key: 'kinds' },
  functionCodes: { words: FUNCTION_WORDS, key: 'functions' },
  licenceClass: { words: LICENCE_WORDS, key: 'licences' },
}

export function claimWord(t: Translator, path: string, value: unknown): string | null {
  const vocabulary = VOCABULARY[path]
  if (!vocabulary) return null
  if (Array.isArray(value)) return value.length > 0 ? value.map((one) => claimWord(t, path, one) ?? String(one)).join(', ') : null
  return typeof value === 'string' && vocabulary.words.has(value) ? t(`countryKnowledge.${vocabulary.key}.${value}`) : null
}
