import { describe, expect, it } from 'vitest'
import { savedWhen } from './saved-when'

const NOW = Date.parse('2026-12-31T12:00:00Z')

describe('when a file on the server was saved', () => {
  it('tells two states of last year apart by their dates', () => {
    expect(savedWhen('2025-03-01T08:00:00Z', 'de-AT', NOW)).not.toBe(savedWhen('2025-01-10T08:00:00Z', 'de-AT', NOW))
    expect(savedWhen('2025-03-01T08:00:00Z', 'de-AT', NOW)).toContain('2025')
  })

  it('says how long ago for what was saved lately', () => {
    expect(savedWhen('2026-12-28T12:00:00Z', 'de-AT', NOW)).toBe('vor 3 Tagen')
  })
})
