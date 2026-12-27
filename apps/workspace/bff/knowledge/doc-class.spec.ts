/**
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest'
import { LEGACY_DOC_CLASSES } from '@/shared/vocabularies.generated'
import { DOC_CLASSES, asDocClass, docClassAuthority, docClassSignal, isOibBinding } from './doc-class'

describe('keys written before the English names', () => {
  test('are each read as a current class', () => {
    for (const [legacy, current] of Object.entries(LEGACY_DOC_CLASSES)) {
      expect(DOC_CLASSES as readonly string[]).toContain(current)
      expect(asDocClass(legacy)).toBe(current)
    }
  })

  test('a current key and an unknown one narrow as before', () => {
    expect(asDocClass('law')).toBe('law')
    expect(asDocClass('nonsense')).toBeUndefined()
    expect(asDocClass(null)).toBeUndefined()
  })
})

describe('doc-class badge derivation', () => {
  test('every base class tints in the law family', () => {
    for (const dc of DOC_CLASSES) {
      expect(docClassSignal(dc)).toBe('law')
    }
  })

  test('authority tag matches the OIB / RIS / ÖNORM rung', () => {
    expect(docClassAuthority('oib_guideline')).toBe('OIB')
    expect(docClassAuthority('oib_definitions')).toBe('OIB')
    expect(docClassAuthority('external_standard')).toBe('ÖNORM')
    expect(docClassAuthority('law')).toBe('RIS')
  })

  test('unknown / null values resolve to the neutral default', () => {
    expect(docClassSignal(null)).toBe('law')
    expect(isOibBinding('nonsense')).toBe(false)
  })

  test('only the guidelines and the definitions they use are binding, never what explains or accompanies them', () => {
    expect(DOC_CLASSES.filter(isOibBinding)).toEqual(['oib_guideline', 'oib_definitions'])
  })
})
