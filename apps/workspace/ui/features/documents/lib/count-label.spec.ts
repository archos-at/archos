// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { countName, sentenceCase } from './count-label'

describe('what a count is called', () => {
  it('writes the words in sentence case, in the reader’s language', () => {
    expect(sentenceCase('  doors  in the   hall ', 'en')).toBe('Doors in the hall')
    expect(sentenceCase('türen', 'de')).toBe('Türen')
  })

  it('names a count by the words the person used, else by what the sheet calls the symbol', () => {
    expect(countName({ kind: 'tür', lookedFor: 'doors', asked: 'doors' })).toBe('doors')
    expect(countName({ kind: 'steckdose', lookedFor: null, asked: null })).toBe('steckdose')
    expect(countName({ kind: null, lookedFor: ' ', asked: null })).toBeNull()
  })
})
