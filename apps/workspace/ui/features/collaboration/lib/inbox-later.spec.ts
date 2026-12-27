import { describe, expect, test } from 'vitest'
import { laterChoices, morningOf } from './inbox-later'

const say = (now: Date): Record<string, string> =>
  Object.fromEntries(laterChoices(now).map(({ choice, at }) => [choice, `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`]))

describe('the moments an item can be put off to', () => {
  test('are in the reader’s own time, the days at eight in the morning', () => {
    expect(say(new Date(2026, 11, 22, 14, 20))).toEqual({ hours: '2026-12-22 17:20', tomorrow: '2026-12-23 8:00', monday: '2026-12-28 8:00', month: '2027-1-22 8:00' })
  })

  test('name Monday once: on a Sunday it is tomorrow, on a Monday the next one', () => {
    expect(say(new Date(2026, 11, 27, 9, 0))).not.toHaveProperty('monday')
    expect(say(new Date(2026, 11, 28, 9, 0)).monday).toBe('2027-1-4 8:00')
  })

  test('a month on from the 31st stays in the next month', () => {
    expect(say(new Date(2027, 0, 31, 9, 0)).month).toBe('2027-2-28 8:00')
  })
})

describe('a day the reader names', () => {
  const now = new Date(2026, 11, 22, 14, 20)
  test('is its morning', () => expect(morningOf('2027-01-15', now)?.getHours()).toBe(8))
  test.each(['2026-12-22', '2026-12-01', '2028-12-22', 'soon'])('%s is refused: past, too far, or no day', (day) => expect(morningOf(day, now)).toBeNull())
})
