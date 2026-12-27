import { describe, expect, it } from 'vitest'
import { filtersInReach, hasDaysBack, withUploadersNamed } from './filter-values'

const caller = { userId: 'user_1', timeZone: 'Europe/Vienna' }
const NOW = new Date('2026-10-17T22:30:00Z')

describe('filtersInReach', () => {
  it('counts days back from today where the office is, and says which day each became', () => {
    const asked = { uploaded: { from: '-7d' }, planDate: { from: '2026-01-01', to: '-1d' }, documentDate: { to: '2026-03-01' } }
    const days = { uploaded: { from: '2026-10-11' }, planDate: { from: '2026-01-01', to: '2026-10-17' } }
    expect(filtersInReach(caller, asked, NOW)).toEqual({ filters: { ...asked, ...days }, days })
    expect(filtersInReach({ ...caller, timeZone: 'America/New_York' }, { uploaded: { from: '-7d' } }, NOW).days).toEqual({ uploaded: { from: '2026-10-10' } })
  })

  it('leaves fixed days and other filters as they are', () => {
    const asked = { uploaded: { from: '2026-10-01' }, currentOnly: true }
    expect(filtersInReach(caller, asked, NOW)).toEqual({ filters: asked, days: null })
    expect(filtersInReach(caller, undefined, NOW)).toEqual({ filters: undefined, days: null })
  })

  it('reads the uploader "me" as the caller, once', () => {
    expect(withUploadersNamed({ uploadedBy: ['me', 'user_1', 'user_2'] }, caller)).toEqual({ uploadedBy: ['user_1', 'user_2'] })
  })
})

describe('hasDaysBack', () => {
  it('finds a relative day in any range', () => {
    expect(hasDaysBack({ photographed: { to: '-30d' } })).toBe(true)
    expect(hasDaysBack({ photographed: { to: '2026-10-01' } })).toBe(false)
    expect(hasDaysBack(undefined)).toBe(false)
  })
})
