import { describe, expect, it } from 'vitest'
import { cadFields as german } from '@/i18n/dictionaries/de/cad-fields'
import { cadFields as english } from '@/i18n/dictionaries/en/cad-fields'
import { fieldWordOf } from './field-names'

const KNOWN = new Set(Object.keys(english))

describe('the name of a changed field', () => {
  it('is said in words of the office, never as the program writes it, also for a name nobody knows', () => {
    for (const name of ['sideMaterial.overridden', 'General_ElementID', 'some.thing.nobodyKnows', 'Unheard_OfProperty']) {
      const word = fieldWordOf(name, KNOWN)
      expect(word && german[word], name).toBeTruthy()
      expect(word && german[word], name).not.toMatch(/[a-z][A-Z]|[._]/)
    }
  })

  it('stays as the office wrote it', () => {
    expect(fieldWordOf('Brandschutz EG', KNOWN)).toBeNull()
  })
})
