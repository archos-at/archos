import { describe, expect, it } from 'vitest'
import { citedPlace } from './cited-place'

describe('the cited place of an opened document', () => {
  it('is the passage the citation names, before the one in the address', () => {
    expect(citedPlace({ passage: 'Die Attika bleibt.', key: 'k1' }, { highlight: 'Dach' })).toEqual({ words: 'Die Attika bleibt.', key: 'k1' })
  })

  it('is the passage in the address when nothing was clicked', () => {
    expect(citedPlace(null, { highlight: 'Dach' })).toEqual({ words: 'Dach', key: 'link:Dach' })
    expect(citedPlace({ key: 'k1' } as never, { highlight: 'Dach' })?.words).toBe('Dach')
  })

  it('is nothing when neither names one', () => {
    expect(citedPlace(null, {} as never)).toBeNull()
  })
})
