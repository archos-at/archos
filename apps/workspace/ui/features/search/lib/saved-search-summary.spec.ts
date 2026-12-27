// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { savedSearchSummary, type SavedSearchSummaryWords } from './saved-search-summary'

const words: SavedSearchSummaryWords = {
  quote: (text) => `„${text}“`,
  register: 'Planliste',
  filter: (filter) => filter.id,
  everything: 'Ohne Begriffe und Filter',
}

describe('savedSearchSummary', () => {
  it('says the words, then the register, then each filter as its chip, in the chips’ order', () => {
    expect(
      savedSearchSummary(
        { query: { text: 'Fluchtweg', kinds: ['document'], sort: 'plan_number', filters: { documentTypes: ['submission_drawing'], currentOnly: true } } },
        words
      )
    ).toBe('„Fluchtweg“ · Planliste · documentTypes:submission_drawing')
  })

  it('names the register of a search saved with words, which has no order of its own', () => {
    expect(savedSearchSummary({ query: { text: 'Schnitt', kinds: ['document'], filters: { currentOnly: true } }, display: { view: 'register' } }, words)).toBe(
      '„Schnitt“ · Planliste'
    )
  })

  it('names no register for a list, and says when a search asks for nothing in particular', () => {
    expect(savedSearchSummary({ query: { text: 'Fluchtweg', filters: { currentOnly: true } } }, words)).toBe('„Fluchtweg“')
    expect(savedSearchSummary({ query: { text: 'Fluchtweg' } }, words)).toBe('„Fluchtweg“ · olderRevisions')
    expect(savedSearchSummary({ query: { filters: { currentOnly: true } } }, words)).toBe('Ohne Begriffe und Filter')
  })
})
