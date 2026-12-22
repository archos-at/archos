import { describe, expect, it } from 'vitest'
import { thinnedOut } from './thinning'

const NOW = new Date('2026-12-22T12:00:00Z')
const state = (id: string, at: string) => ({ id, createdAt: new Date(at) })

describe('thinnedOut', () => {
  it('keeps every state of the last two days', () => {
    expect(thinnedOut([state('a', '2026-12-22T08:00:00Z'), state('b', '2026-12-22T09:00:00Z'), state('c', '2026-12-21T09:00:00Z')], NOW)).toEqual([])
  })

  it('keeps the last state of an older day, and the last of a week after a month', () => {
    const states = [
      state('new', '2026-12-22T08:00:00Z'),
      state('evening', '2026-12-15T18:00:00Z'),
      state('noon', '2026-12-15T12:00:00Z'),
      state('day before', '2026-12-14T12:00:00Z'),
      state('late in the week', '2026-10-07T12:00:00Z'),
      state('early in the week', '2026-10-06T12:00:00Z'),
    ]
    expect(thinnedOut(states, NOW)).toEqual(['noon', 'early in the week'])
  })

  it('never drops the newest, however old', () => {
    expect(thinnedOut([state('only', '2024-01-01T00:00:00Z'), state('older', '2023-12-31T23:00:00Z')], NOW)).toEqual([])
    expect(thinnedOut([], NOW)).toEqual([])
  })
})
