import { describe, expect, it } from 'vitest'
import { locales } from '@/i18n/config'
import { translatorFor } from '@/i18n/namespace'
import { lawMapCopy } from '@/i18n/namespaces/law-map'
import { platformCopy } from '@/i18n/namespaces/platform'
import { KNOWLEDGE_RECORD_TYPES, KNOWLEDGE_WORK_KINDS } from '@/lib/base-knowledge/wire/vocab'
import { claimWord } from './claim-words'

describe.each(locales)('what the law map calls things (%s)', (locale) => {
  const t = translatorFor(platformCopy, locale)

  it.each(KNOWLEDGE_RECORD_TYPES)('has a word for a %s record', (type) => {
    expect(translatorFor(lawMapCopy, locale)(`recordType.${type}`)).not.toContain('recordType')
  })

  it.each(KNOWLEDGE_WORK_KINDS)('has a word for the kind of work %s', (kind) => {
    const word = claimWord(t, 'kind', kind)
    expect(word).toBeTruthy()
    expect(word).not.toContain('countryKnowledge')
  })
})

describe('claimWord', () => {
  const t = translatorFor(platformCopy, 'en')

  it('says each function of a list, and keeps a code it has no word for', () => {
    expect(claimWord(t, 'functionCodes', ['fire', 'unheard_of'])).toBe('Fire safety, unheard_of')
  })

  it('leaves a field outside the vocabularies to the map', () => {
    expect(claimWord(t, 'title', 'guideline')).toBeNull()
  })
})
