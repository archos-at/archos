/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { SAVED_SEARCH_NAME_MAX } from '@/lib/search/saved-search-wire'
import { suggestSavedSearchName } from './saved-search-name'

describe('suggestSavedSearchName', () => {
  it('stays within the name’s limit, cut at a word with an ellipsis', () => {
    const name = suggestSavedSearchName('Brandschutz', Array.from({ length: 30 }, (_, index) => `Schlagwort ${index}`))
    expect(name.length).toBeLessThanOrEqual(SAVED_SEARCH_NAME_MAX)
    expect(name.endsWith('…')).toBe(true)
    expect(name).not.toMatch(/[,\s]…$/)
  })
})
