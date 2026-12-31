// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { kindCountsKnown, withHitsFirst } from './sections'

const empty = { hits: [], total: 0, totalIsLowerBound: false, nextCursor: null }

describe('kindCountsKnown', () => {
  it('shows counts once every tab’s count is known, a kind set aside by a filter not holding the others back', () => {
    expect(kindCountsKnown({ sections: { document: empty, folder: empty }, setAside: {} }, ['document', 'folder'])).toBe(true)
    expect(kindCountsKnown({ sections: { document: empty }, setAside: { folder: 'document_filters' } }, ['document', 'folder'])).toBe(true)
  })

  it('shows none while a tab’s kind was not searched, or before the first answer', () => {
    expect(kindCountsKnown({ sections: { document: empty }, setAside: {} }, ['document', 'annotation', 'folder'])).toBe(false)
    expect(kindCountsKnown(null, ['document'])).toBe(false)
  })
})

describe('withHitsFirst', () => {
  it('leads with the kinds that found something, each group in its usual order', () => {
    const found = { ...empty, total: 2 }
    expect(withHitsFirst(['document', 'decision', 'folder', 'conversation'], { document: empty, decision: found, folder: empty, conversation: found })).toEqual(['decision', 'conversation', 'document', 'folder'])
  })
})
