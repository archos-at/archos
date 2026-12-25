import { describe, expect, it } from 'vitest'
import { locales } from '@/i18n/config'
import { platformCopy } from '@/i18n/namespaces/platform'
import { translatorFor } from '@/i18n/namespace'
import { KNOWLEDGE_RECORD_TYPES, KNOWLEDGE_WORK_KINDS } from '@/lib/base-knowledge/wire/vocab'
import { wordingFor } from './change-request-wording'

describe.each(locales)('what a change request calls things (%s)', (locale) => {
  const t = translatorFor(platformCopy, locale)

  it.each(KNOWLEDGE_RECORD_TYPES)('has a word for a %s record', (type) => {
    expect(t(`countryKnowledge.recordTypes.${type}`)).not.toContain('countryKnowledge')
  })

  it.each(KNOWLEDGE_WORK_KINDS)('has a word for the kind of work %s', (kind) => {
    const word = wordingFor(t, locale).kindWord(kind)
    expect(word).toBeTruthy()
    expect(word).not.toContain('countryKnowledge')
  })
})
