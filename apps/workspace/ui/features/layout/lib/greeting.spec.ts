import { describe, expect, test } from 'vitest'
import { chat as de } from '@/i18n/dictionaries/de/chat'
import { chat as en } from '@/i18n/dictionaries/en/chat'
import { greetingIn } from './greeting'

describe('greetingIn', () => {
  test.each([
    ['2026-12-23T22:59:00Z', 'evening'],
    ['2026-12-23T23:00:00Z', 'smallHours'],
    ['2026-12-24T01:19:00Z', 'smallHours'],
    ['2026-12-24T03:59:00Z', 'smallHours'],
    ['2026-12-24T04:00:00Z', 'morning'],
    ['2026-12-24T10:59:00Z', 'morning'],
    ['2026-12-24T11:00:00Z', 'afternoon'],
    ['2026-12-24T16:00:00Z', 'evening'],
  ] as const)('at %s it is %s in Vienna', (at, greeting) => {
    expect(greetingIn('Europe/Vienna', new Date(at))).toBe(greeting)
  })

  test('the same instant greets by the clocks of the zone it is asked in', () => {
    const at = new Date('2026-12-24T08:00:00Z')
    expect(greetingIn('Europe/Vienna', at)).toBe('morning')
    expect(greetingIn('America/New_York', at)).toBe('smallHours')
  })

  test('in the small hours no dictionary wishes a good evening or a good morning', () => {
    for (const greeting of [de.greeting, en.greeting]) {
      expect(greeting.smallHours).not.toBe(greeting.evening)
      expect(greeting.smallHours).not.toBe(greeting.morning)
    }
  })
})
