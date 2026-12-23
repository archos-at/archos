import { describe, expect, test } from 'vitest'
import { greetingIn } from './greeting'

describe('greetingIn', () => {
  test.each([
    ['2026-12-23T23:07:00Z', 'evening'],
    ['2026-12-24T03:59:00Z', 'evening'],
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
    expect(greetingIn('America/New_York', at)).toBe('evening')
  })
})
