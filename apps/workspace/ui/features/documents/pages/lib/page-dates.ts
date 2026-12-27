import { parseDate, weekdayNames } from '@ui-sdk/core/date'
import { readDateText } from '@/components/ui/date-input'
import { locales, type Locale } from '@/i18n/config'
import { addCalendarDays } from '@/lib/format'
import { HOME_COUNTRY_LOCALES } from '@/lib/organizations/home-country'

export interface OfferedDate {
  readonly day: string
  readonly name: string
  readonly hint: string | null
  readonly text: string
}

interface MeantDay {
  readonly day: string
  readonly spelling?: string
}

const WEEK = 7
const NEAR_DAYS = [0, 1, 2, -1, -2]
const FIRST_DAYS = [0, 1]
const TOLD_IN_DAYS = 31
const LEAP_CYCLE_YEARS = 8
const ENOUGH_LETTERS = 3
const IN_NUMBERS = /^(?:\d{1,2}[./]\d{1,2}(?:[./](?:\d{2}|\d{4})?)?|\d{4}-\d{1,2}-\d{1,2})$/
const WITH_YEAR = /\d\D+\d/

const SPELLINGS = [...new Set([...locales, ...Object.values(HOME_COUNTRY_LOCALES)])]
const isSpellingOf = (spelling: string, locale: Locale): boolean => new Intl.Locale(spelling).language === locale
const ownFirst = (locale: Locale): string[] => SPELLINGS.toSorted((one, other) => Number(isSpellingOf(other, locale)) - Number(isSpellingOf(one, locale)))

const folded = (text: string): string => text.toLocaleLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim()
const relative = (locale: string, count: number, unit: Intl.RelativeTimeFormatUnit): string => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(count, unit)
const daysFrom = (today: string, day: string): number => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000)
const weekdayOf = (day: string): number => new Date(day).getUTCDay()

function nearDays(query: string, locale: Locale): number[] {
  return NEAR_DAYS.filter((days) =>
    locales.some((language) => {
      const words = folded(relative(language, days, 'day'))
      return words.startsWith(query) && (language === locale || query.length >= ENOUGH_LETTERS) && /\d/.test(words) === /\d/.test(query)
    })
  )
}

const TURNS = new Map<string, -1 | 0 | 1>(
  locales.flatMap((language) =>
    ([-1, 0, 1] as const).flatMap((turn) => (['week', 'month', 'year'] as const).map((unit): [string, -1 | 0 | 1] => [folded(relative(language, turn, unit)).split(' ')[0] ?? '', turn]))
  )
)

function weekdayNamed(word: string): { readonly weekday: number; readonly isWhole: boolean } | null {
  for (const isWhole of [true, false]) {
    if (!isWhole && word.length < ENOUGH_LETTERS) return null
    for (const locale of locales) {
      for (const width of ['long', 'short'] as const) {
        const weekday = weekdayNames(locale, width).findIndex((name) => (isWhole ? folded(name).replace(/\.$/, '') === word : folded(name).startsWith(word)))
        if (weekday !== -1) return { weekday, isWhole }
      }
    }
  }
  return null
}

function weekdays(query: string, today: string): number[] {
  const words = query.replace(/\.$/, '').split(' ')
  const named = words.length <= 2 ? weekdayNamed(words.at(-1) ?? '') : null
  const turn = words.length === 2 ? TURNS.get(words[0] ?? '') : null
  if (!named || turn === undefined) return []
  const ahead = (named.weekday - weekdayOf(today) + WEEK) % WEEK
  if (turn === -1) return [ahead - WEEK]
  const first = turn === 1 && ahead === 0 ? WEEK : ahead
  return named.isWhole && turn !== 0 ? [first, first + WEEK] : [first]
}

const inYearOf = (day: string, today: string): string | null => {
  const same = `${today.slice(0, 4)}${day.slice(4)}`
  return parseDate(same) ?? null
}

const comingAndGone = (coming: string, today: string): string[] => {
  const gone = inYearOf(coming, today)
  return gone !== null && gone < coming ? [coming, gone] : [coming]
}

function daysInNumbers(query: string, locale: Locale, today: string): string[] {
  const written = query.replaceAll(' ', '')
  const reading = IN_NUMBERS.test(written) ? readDateText(written, locale, { year: 'next', today }) : null
  if (!reading || !('day' in reading)) return []
  return written.split(/\D+/).filter(Boolean).length === 2 ? comingAndGone(reading.day, today) : [reading.day]
}

function daysWithMonth(typed: string, locale: Locale, today: string): MeantDay[] {
  if (!/\d/.test(typed) || !/\p{L}{3}/u.test(typed)) return []
  const thisYear = Number(today.slice(0, 4))
  for (const spelling of ownFirst(locale)) {
    const kept = isSpellingOf(spelling, locale) ? { spelling } : {}
    const inYear = (year: number): string | undefined => parseDate(typed, spelling, { referenceDate: `${year}-01-01` })
    if (WITH_YEAR.test(typed)) {
      const day = inYear(thisYear)
      if (day) return [{ day, ...kept }]
      continue
    }
    const coming = Array.from({ length: LEAP_CYCLE_YEARS + 1 }, (_, years) => inYear(thisYear + years)).find((day) => day !== undefined && day >= today)
    if (coming) return comingAndGone(coming, today).map((day) => ({ day, ...kept }))
  }
  return []
}

export function datesFor(typed: string, locale: Locale, today: string): OfferedDate[] {
  const query = folded(typed)
  const spelled = (day: string, spelling: string, options: Intl.DateTimeFormatOptions = {}): string =>
    new Intl.DateTimeFormat(spelling, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC', ...options }).format(new Date(day))
  const near = (query === '' ? FIRST_DAYS : nearDays(query, locale)).map((days): OfferedDate => {
    const day = addCalendarDays(today, days)
    const name = relative(locale, days, 'day')
    const text = spelled(day, locale)
    return { day, name: name.charAt(0).toLocaleUpperCase(locale) + name.slice(1), hint: text, text }
  })
  const meant: MeantDay[] = query === '' ? [] : [...weekdays(query, today).map((days) => ({ day: addCalendarDays(today, days) })), ...daysInNumbers(query, locale, today).map((day) => ({ day })), ...daysWithMonth(typed, locale, today)]
  const dated = meant.map(({ day, spelling = locale }): OfferedDate => {
    const days = daysFrom(today, day)
    return { day, name: spelled(day, spelling, { weekday: 'long' }), hint: Math.abs(days) <= TOLD_IN_DAYS ? relative(locale, days, 'day') : null, text: spelled(day, spelling) }
  })
  return [...near, ...dated].filter(({ day }, at, all) => all.findIndex((other) => other.day === day) === at)
}
