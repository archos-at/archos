/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { parseRevisionFacts } from './revision-facts'

describe('parseRevisionFacts', () => {
  it('keeps the facts that are valid and drops the rest field by field', () => {
    expect(
      parseRevisionFacts({
        document_number: 'A-101',
        revision: '   ',
        revision_date: '14.03.2026',
        scale: 42,
        page: 0,
      })
    ).toEqual({ documentNumber: 'A-101' })
  })

  it('accepts only a strict ISO calendar date for the revision date', () => {
    expect(parseRevisionFacts({ revision_date: '2026-03-14' })).toEqual({
      revisionDate: '2026-03-14',
    })
    expect(parseRevisionFacts({ revision_date: '2026-03-14T09:00:00' })).toBeNull()
    expect(parseRevisionFacts({ revision_date: 20260314 })).toBeNull()
  })

  it('accepts a page only as a positive integer no greater than 2000', () => {
    expect(parseRevisionFacts({ page: 1 })).toEqual({ page: 1 })
    expect(parseRevisionFacts({ page: 2000 })).toEqual({ page: 2000 })
    expect(parseRevisionFacts({ page: 2001 })).toBeNull()
    expect(parseRevisionFacts({ page: 1.5 })).toBeNull()
    expect(parseRevisionFacts({ page: -3 })).toBeNull()
    expect(parseRevisionFacts({ page: '2' })).toBeNull()
    expect(parseRevisionFacts({ page: Number.NaN })).toBeNull()
  })
})
