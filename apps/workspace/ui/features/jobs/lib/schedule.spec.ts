/**
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import {
  cadenceOf,
  whenSummary,
  defaultDueAt,
  toDateTimeLocal,
  buildCron,
  DEFAULT_CRON_PARTS,
  isPlausibleCron,
  parseCronParts,
  partsToTimeValue,
  scheduleSummary,
  timeValueToParts,
  weekdayName,
  type CronParts,
} from './schedule'

const parts = (overrides: Partial<CronParts> = {}): CronParts => ({
  ...DEFAULT_CRON_PARTS,
  ...overrides,
})

describe('buildCron', () => {
  test('writes the five fields each cadence needs, and stars the rest', () => {
    expect(buildCron(parts({ frequency: 'hourly', minute: 15 }))).toBe('15 * * * *')
    expect(buildCron(parts({ frequency: 'daily', hour: 6, minute: 0 }))).toBe('0 6 * * *')
    expect(buildCron(parts({ frequency: 'weekly', hour: 8, minute: 30, weekdays: [3] }))).toBe(
      '30 8 * * 3',
    )
    expect(buildCron(parts({ frequency: 'monthly', hour: 6, minute: 0, monthDay: 1 }))).toBe(
      '0 6 1 * *',
    )
  })

  test('clamps out-of-range input rather than emitting an unparseable field', () => {
    expect(buildCron(parts({ frequency: 'daily', hour: 99, minute: -4 }))).toBe('0 23 * * *')
    expect(buildCron(parts({ frequency: 'monthly', monthDay: 31 }))).toBe('0 6 28 * *')
  })
})

describe('parseCronParts', () => {
  test('round-trips everything buildCron can emit', () => {
    const cases: CronParts[] = [
      parts({ frequency: 'hourly', minute: 45 }),
      parts({ frequency: 'daily', hour: 17, minute: 5 }),
      parts({ frequency: 'weekly', hour: 8, minute: 30, weekdays: [0] }),
      parts({ frequency: 'monthly', hour: 6, minute: 0, monthDay: 14 }),
    ]
    for (const original of cases) {
      const parsed = parseCronParts(buildCron(original))
      expect(parsed).not.toBeNull()
      expect(buildCron(parsed as CronParts)).toBe(buildCron(original))
    }
  })

  test('several weekdays round-trip — "Mo, Mi, Fr" is one expression, not a custom one', () => {
    const many = parts({ frequency: 'weekly', hour: 6, minute: 0, weekdays: [1, 3, 5] })
    expect(buildCron(many)).toBe('0 6 * * 1,3,5')
    expect(parseCronParts('0 6 * * 1,3,5')?.weekdays).toEqual([1, 3, 5])
  })

  test('an empty weekday list falls back to Monday — cron cannot write "never"', () => {
    expect(buildCron(parts({ frequency: 'weekly', weekdays: [] }))).toBe('0 6 * * 1')
  })

  test('refuses anything the composer cannot express, so the cron field shows instead', () => {
    for (const cron of [
      '*/15 * * * *', // stepped minute
      '0 */2 * * *', // stepped hour
      '0 6 * * 1-5',
      '0 6,18 * * *', // an hour list
      '0 6 1 3 *', // a specific month
      '0 6 1 * 1', // day-of-month AND weekday
      '0 6 * *', // four fields
      '',
    ]) {
      expect(parseCronParts(cron), cron).toBeNull()
    }
  })

  test('null and undefined are "no schedule", not a parse failure to report', () => {
    expect(parseCronParts(null)).toBeNull()
    expect(parseCronParts(undefined)).toBeNull()
  })
})

describe('time round trip', () => {
  test('pads both halves, so an input element accepts it', () => {
    expect(partsToTimeValue(parts({ hour: 6, minute: 5 }))).toBe('06:05')
  })

  test('reads a time back, and rejects one no clock shows', () => {
    expect(timeValueToParts('08:30')).toEqual({ hour: 8, minute: 30 })
    expect(timeValueToParts('24:00')).toBeNull()
    expect(timeValueToParts('8:3')).toBeNull()
    expect(timeValueToParts('nonsense')).toBeNull()
  })
})

describe('isPlausibleCron', () => {
  test('catches the obvious typo and defers the rest to the server', () => {
    expect(isPlausibleCron('0 6 * * 1')).toBe(true)
    expect(isPlausibleCron('*/15 9-17 * * 1-5')).toBe(true)
    expect(isPlausibleCron('0 6 * *')).toBe(false)
    expect(isPlausibleCron('0 6 * * MON')).toBe(false)
  })
})

describe('weekdayName', () => {
  test('numbers the week the way cron does — 0 is Sunday', () => {
    expect(weekdayName(0, 'en-GB')).toBe('Sunday')
    expect(weekdayName(1, 'en-GB')).toBe('Monday')
    expect(weekdayName(6, 'en-GB')).toBe('Saturday')
  })
})

describe('scheduleSummary', () => {
  const t = (key: string, values: Record<string, string | number> = {}): string =>
    `${key}(${Object.entries(values)
      .map(([name, value]) => `${name}=${value}`)
      .join(',')})`

  test('a schedule with no cron is manual, and says so without inventing a cadence', () => {
    expect(scheduleSummary(t, null, 'Europe/Vienna', 'de-AT')).toBe('list.manualOnly()')
  })

  test('names the weekday and the time for a weekly schedule', () => {
    const summary = scheduleSummary(t, '30 8 * * 3', 'Europe/Vienna', 'de-AT', {
      withTimezone: false,
    })
    expect(summary).toContain('schedule.summaryWeekly')
    expect(summary).toContain('weekday=Mittwoch')
  })

  test('shows an inexpressible cron verbatim rather than paraphrasing it', () => {
    const summary = scheduleSummary(t, '*/7 3 * * 1-5', 'UTC', 'de-AT', { withTimezone: false })
    expect(summary).toBe('schedule.summaryCustom(cron=*/7 3 * * 1-5)')
  })

  test('the timezone rides along unless the caller has room for it elsewhere', () => {
    expect(scheduleSummary(t, '0 6 * * *', 'Europe/Vienna', 'de-AT')).toContain(
      'schedule.inTimezone',
    )
  })
})

describe('the schedule in each language', () => {
  const say = (locale: 'de' | 'en', cron: string) => {
    const words = jobsCopy.messages[locale]
    const t = (key: string, values: Record<string, string | number> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.replace(`{${name}}`, String(value)),
        words.schedule[key.replace('schedule.', '') as 'summaryWeekly'],
      )
    return scheduleSummary(t, cron, 'Europe/Vienna', locale, { withTimezone: false })
  }

  test.each([
    ['0 6 * * 1', 'Jeden Montag um 06:00 Uhr', 'Every Monday at 06:00 AM'],
    ['0 6 * * 0,1,3', 'Jeden Montag, Mittwoch und Sonntag um 06:00 Uhr', 'Every Monday, Wednesday, and Sunday at 06:00 AM'],
    ['0 6 * * 1,2,3,4,5', 'Montag bis Freitag um 06:00 Uhr', 'Monday to Friday at 06:00 AM'],
    ['15 * * * *', 'Stündlich zur Minute 15', 'Every hour at :15'],
    ['0 6 14 * *', 'Monatlich am 14. um 06:00 Uhr', 'Monthly on day 14 at 06:00 AM'],
  ])('%s', (cron, german, english) => {
    expect(say('de', cron)).toBe(german)
    expect(say('en', cron)).toBe(english)
  })
})

describe('cadenceOf', () => {
  test('reads the three shapes off the two mutually exclusive wire fields', () => {
    expect(cadenceOf({ scheduleCron: '0 6 * * 1', dueAt: null })).toBe('recurring')
    expect(cadenceOf({ scheduleCron: null, dueAt: '2026-10-02T07:00:00Z' })).toBe('once')
    expect(cadenceOf({ scheduleCron: null, dueAt: null })).toBe('manual')
  })
})

describe('whenSummary', () => {
  const t = (key: string, values: Record<string, string | number> = {}): string =>
    `${key}(${Object.entries(values)
      .map(([name, value]) => `${name}=${value}`)
      .join(',')})`

  test('a one-shot reads as its date, not as "manual only"', () => {
    const summary = whenSummary(
      t,
      { scheduleCron: null, dueAt: '2026-10-02T07:00:00Z', scheduleTimezone: 'Europe/Vienna' },
      'de-AT',
      { withTimezone: false },
    )
    expect(summary).toContain('list.onceOn')
    expect(summary).not.toContain('manualOnly')
  })

  test('a one-shot is told in its own time zone, the one it names, wherever the reader is', () => {
    const job = { scheduleCron: null, dueAt: '2026-09-18T21:59:59.999Z' }
    const vienna = whenSummary(t, { ...job, scheduleTimezone: 'Europe/Vienna' }, 'de-AT')
    expect(vienna).toContain('18.09.2026, 23:59')
    expect(vienna).toContain('timezone=Europe/Vienna')
    expect(whenSummary(t, { ...job, scheduleTimezone: 'Asia/Tokyo' }, 'de-AT')).toContain('19.09.2026, 06:59')
  })

  test('still defers to the cron summary for a recurring task', () => {
    const summary = whenSummary(
      t,
      { scheduleCron: '0 6 * * *', dueAt: null, scheduleTimezone: 'UTC' },
      'de-AT',
      { withTimezone: false },
    )
    expect(summary).toContain('schedule.summaryDaily')
  })

  test('and to manual when there is neither', () => {
    expect(
      whenSummary(t, { scheduleCron: null, dueAt: null, scheduleTimezone: 'UTC' }, 'de-AT')
    ).toBe('list.manualOnly()')
  })
})

describe('defaultDueAt', () => {
  test('is tomorrow at 09:00, never now', () => {
    const due = defaultDueAt(new Date('2026-09-16T14:37:12'))
    expect(due.getDate()).toBe(17)
    expect(due.getHours()).toBe(9)
    expect(due.getMinutes()).toBe(0)
  })
})

describe('toDateTimeLocal', () => {
  test('formats in local parts, so the input shows the time the reader picked', () => {
    const local = new Date(2026, 9, 2, 9, 5)
    expect(toDateTimeLocal(local)).toBe('2026-10-02T09:05')
  })
})
