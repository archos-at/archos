import type { Translator } from '@/i18n'
import { KNOWLEDGE_WORK_KINDS } from '@/lib/base-knowledge/wire/vocab'
import type { Wording } from './change-request-format'

const KIND_WORDS = new Set([
  ...KNOWLEDGE_WORK_KINDS,
  'union',
  'country',
  'state',
  'district',
  'municipality',
  'city_district',
])
const FUNCTION_WORDS = new Set(['building_permit', 'heritage', 'fire'])
const LICENCE_WORDS = new Set(['public_open', 'public_restricted', 'licensed'])

export function wordingFor(t: Translator, locale: string): Wording {
  return {
    locale,
    kindWord: (kind) => (KIND_WORDS.has(kind) ? t(`countryKnowledge.kinds.${kind}`) : null),
    functionWord: (code) => (FUNCTION_WORDS.has(code) ? t(`countryKnowledge.functions.${code}`) : null),
    licenceWord: (licence) => (LICENCE_WORDS.has(licence) ? t(`countryKnowledge.licences.${licence}`) : null),
  }
}
