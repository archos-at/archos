import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { dayBoundSchema, dayOf, sinceSchema } from './day-bound'

describe('dayBoundSchema', () => {
  it.each(['2026-12-01', '-7d', '-0d', '-365d'])('takes %s', (bound) => {
    expect(dayBoundSchema.parse(bound)).toBe(bound)
  })

  it.each(['2026-02-31', '7d', '-7', '-7w', 'last week', '01.12.2026', '-12345d', ''])('refuses %j and says what to send', (bound) => {
    const refused = dayBoundSchema.safeParse(bound)
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0].message).toContain('YYYY-MM-DD')
  })

  it('shows its two spellings in the schema a caller reads', () => {
    expect(z.toJSONSchema(z.object({ since: sinceSchema('issues changed') })).properties?.since).toMatchObject({
      pattern: '^(\\d{4}-\\d{2}-\\d{2}|-\\d{1,4}d)$',
      description: 'Only issues changed on or after this day: YYYY-MM-DD, or days back from today such as -7d.',
    })
  })
})

describe('dayOf', () => {
  it('counts back over a month and a year, and leaves a named day alone', () => {
    expect(dayOf('-7d', '2026-12-23')).toBe('2026-12-16')
    expect(dayOf('-30d', '2027-01-05')).toBe('2026-12-06')
    expect(dayOf('-0d', '2026-12-23')).toBe('2026-12-23')
    expect(dayOf('2026-12-01', '2026-12-23')).toBe('2026-12-01')
  })
})
