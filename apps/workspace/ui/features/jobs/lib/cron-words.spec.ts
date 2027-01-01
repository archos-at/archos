/**
 * @vitest-environment node
 */

import { CronExpressionParser } from 'cron-parser'
import { describe, expect, test } from 'vitest'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { createTranslator } from '@/i18n/translate'
import { readCronFields } from './cron-fields'
import { cronInWords } from './cron-words'
import { buildCron, parseCronParts } from './schedule'

const say = (cron: string, locale: 'en' | 'de' = 'en') => cronInWords(createTranslator(jobsCopy.messages[locale]), cron, locale)

const START = new Date('2027-01-31T10:20:00Z')
const nextTimes = (cron: string, count = 40): string[] => {
  const times = CronExpressionParser.parse(cron, { tz: 'UTC', currentDate: START })
  return Array.from({ length: count }, () => times.next().toDate().toISOString())
}

const fieldsHold = (cron: string, iso: string): boolean => {
  const at = new Date(iso)
  const fields = readCronFields(cron)!
  return (
    fields.minutes.includes(at.getUTCMinutes()) &&
    fields.hours.includes(at.getUTCHours()) &&
    fields.monthDays.includes(at.getUTCDate()) &&
    fields.months.includes(at.getUTCMonth() + 1) &&
    fields.weekdays.includes(at.getUTCDay())
  )
}

const FIELDS = [
  ['0', '15', '*/15', '*/30', '0,30', '5,20'],
  ['*', '7', '6,18', '7,12,17', '*/2', '*/5', '8-17', '8-18/2', '20-23', '1/6'],
  ['*', '1', '1,15', '31', '1-5', '*/10', '1-31'],
  ['*', '3', '1,4,7,10', '*/2', 'JAN', '6-8'],
  ['*', '1', '1-5', 'MON-FRI', '7', '6,0', '0-6', 'sat,sun', '*/2'],
]
const everyCombination = FIELDS.reduce<string[]>((heads, field) => (heads.length ? heads.flatMap((head) => field.map((value) => `${head} ${value}`)) : field), [])
const sample = everyCombination.filter((_, index) => index % 23 === 0)

describe('a cron in words', () => {
  test('is only said where the fields alone decide when it runs', () => {
    const wrong = sample.filter((cron) => say(cron) !== null && !nextTimes(cron, 12).every((time) => fieldsHold(cron, time)))
    expect(wrong).toEqual([])
    expect(sample.filter((cron) => say(cron) !== null).length).toBeGreaterThan(50)
  })

  test('says different sentences for schedules that differ', () => {
    const byWords = new Map<string, string>()
    for (const cron of sample) {
      const words = say(cron)
      if (words === null) continue
      const times = nextTimes(cron).join()
      expect(byWords.get(words) ?? times, `${cron}: ${words}`).toBe(times)
      byWords.set(words, times)
    }
  })

  test('opens in the simple form only when that writes a cron with the same times', () => {
    const simple = everyCombination.filter((cron) => parseCronParts(cron) !== null)
    expect(simple.length).toBeGreaterThan(3)
    for (const cron of simple) expect(nextTimes(buildCron(parseCronParts(cron)!)), cron).toEqual(nextTimes(cron))
  })

  test.each([
    ['0 6,18 * * *', 'Daily at 06:00 AM and 06:00 PM', 'Täglich um 06:00 und 18:00 Uhr'],
    ['*/30 8-17 * * 1-5', 'Monday to Friday every 30 minutes from 08:00 AM to 05:30 PM', 'Montag bis Freitag alle 30 Minuten von 08:00 bis 17:30 Uhr'],
    ['* * * * *', 'Every minute', 'Jede Minute'],
    ['* 8-9 * * *', 'Every minute from 08:00 AM to 09:59 AM', 'Jede Minute von 08:00 bis 09:59 Uhr'],
    ['0 */4 * * *', 'Every 4 hours', 'Alle 4 Stunden'],
    ['0 8-17 * * *', 'Every hour from 08:00 AM to 05:00 PM', 'Stündlich von 08:00 bis 17:00 Uhr'],
    ['0 8 1 1,4,7,10 *', 'On day 1 of January, April, July, and October at 08:00 AM', 'Am 1. Januar, April, Juli und Oktober um 08:00 Uhr'],
    ['0 7 31 * *', 'Monthly on day 31 at 07:00 AM, only in months that have that day', 'Monatlich am 31. um 07:00 Uhr, nur in Monaten mit diesem Tag'],
    ['0 8 * 3 MON', 'Every Monday at 08:00 AM, only in March', 'Jeden Montag um 08:00 Uhr, nur im März'],
  ])('%s', (cron, english, german) => {
    expect(say(cron, 'en')).toBe(english)
    expect(say(cron, 'de')).toBe(german)
  })

  test.each(['0 7 1 * 1', '0 7 * * 1#1', '0 7 L * *', '0 7 * *', '60 7 * * *', '0 17-8 * * *', `15/${'9'.repeat(310)} 6 * * *`, 'soon'])('leaves %s as it is written', (cron) => {
    expect(say(cron)).toBeNull()
  })
})
