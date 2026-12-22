// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { READING_FAILURES } from '@/lib/documents/reading-failure'
import { ingestFailureSentence } from './ingest-failure'

const t = translatorFor(filesCopy, 'de')

describe('ingestFailureSentence', () => {
  it.each((['en', 'de'] as const).flatMap((locale) => READING_FAILURES.map((reason) => [locale, reason] as const)))(
    'has a sentence of its own in %s for every reason a reading fails with (%s)',
    (locale, reason) => {
      const said = translatorFor(filesCopy, locale)
      const sentence = ingestFailureSentence(reason, said)

      expect(sentence).not.toBe(ingestFailureSentence('a reason nobody sends', said))
      expect(sentence).not.toContain('ingestFailure.')
    }
  )

  it('says the general sentence for a stored text that is no reason', () => {
    expect(ingestFailureSentence('pdf_pages_unreadable: 7 of 12 pages could not be read', t)).toBe(t('ingestFailure.unknown'))
  })
})
