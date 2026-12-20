/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { FINGERPRINT_KEYS } from '@/lib/cross-project/fingerprint'
import { experienceVocabulary } from './vocabulary'
import { experienceVocabularySchema } from './types'

describe('experienceVocabulary', () => {
  const vocabulary = experienceVocabulary()

  it('covers every fingerprint key, each with options', () => {
    for (const key of FINGERPRINT_KEYS) {
      const entry = vocabulary[key]
      expect(entry, key).toBeDefined()
      expect(entry.options.length, key).toBeGreaterThan(0)
    }
  })

  it('leaves out the wizard\'s „noch offen": no document states that a question is undecided', () => {
    for (const entry of Object.values(experienceVocabulary())) {
      expect(entry.options.map((option) => option.token)).not.toContain('offen')
    }
  })

  it('is valid against the wire schema the backend request carries', () => {
    expect(experienceVocabularySchema.safeParse(vocabulary).success).toBe(true)
  })
})
