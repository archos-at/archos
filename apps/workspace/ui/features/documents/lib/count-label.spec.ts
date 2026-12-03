import { describe, expect, it } from 'vitest'
import { countSubject, sentenceCase } from './count-label'

describe('what a count is called', () => {
  it('writes typed words in sentence case, in the reader’s language', () => {
    expect(sentenceCase('  doors  in the   hall ', 'en')).toBe('Doors in the hall')
    expect(sentenceCase('türen', 'de')).toBe('Türen')
  })

  it('names a known kind by the kind, whether pointed at, typed or picked as a suggestion', () => {
    expect(countSubject({ kind: 'door', lookedFor: 'doors', asked: 'doors' })).toEqual({ kind: 'door', words: null })
    expect(countSubject({ kind: null, lookedFor: 'wc', asked: 'wc' })).toEqual({ kind: 'wc', words: null })
  })

  it('keeps the words when the kind is not known, and never calls them “other”', () => {
    expect(countSubject({ kind: 'other', lookedFor: 'socket outlets', asked: 'socket outlets' })).toEqual({ kind: null, words: 'socket outlets' })
    expect(countSubject({ kind: null, lookedFor: null, asked: null })).toEqual({ kind: null, words: null })
  })
})
