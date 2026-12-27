// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { nextOccurrences } from './occurrences'

describe('nextOccurrences', () => {
  const after = new Date('2026-09-14T00:00:00+02:00')

  test('returns the next n firings, strictly after the given instant', async () => {
    const dates = await nextOccurrences('0 6 * * *', 'Europe/Vienna', 3, after)
    expect(dates).toHaveLength(3)
    expect(dates.every((date) => date > after)).toBe(true)
    expect(dates[1].getTime() - dates[0].getTime()).toBe(24 * 60 * 60 * 1000)
  })

  test('an unreadable expression yields nothing — the caller renders a sentence', async () => {
    expect(await nextOccurrences('not a cron', 'UTC', 3, after)).toEqual([])
  })

  test('a finite expression runs out instead of throwing', async () => {
    expect(await nextOccurrences('0 6 30 2 *', 'UTC', 3, after)).toEqual([])
  })
})
