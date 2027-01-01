import { formatTimeOfDay, isWeekdays, mondayFirst, weekdayName } from './calendar-words'
import { readCronFields, stepOf, type CronFields } from './cron-fields'

type Translate = (key: string, values?: Record<string, string | number>) => string

const MOST_NAMED = 6
const DAYS_EVERY_YEAR = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** A cron as a sentence, or null where a sentence would leave something out. */
export function cronInWords(t: Translate, cron: string, locale: string): string | null {
  const fields = readCronFields(cron)
  if (!fields) return null
  const everyDay = fields.monthDays.length === 31 && fields.weekdays.length === 7
  const times = timesInWords(t, fields, locale)
  if (!times) return null
  const sentence = everyDay && !times.named ? times.text : withDays(t, fields, times.text, locale)
  if (!sentence) return null
  const only = onlyIn(t, fields, locale)
  const text = only ? t('schedule.only', { sentence, only }) : sentence
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}

const listed = (names: readonly string[], locale: string): string => new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)

function timesInWords(t: Translate, { minutes, hours }: CronFields, locale: string): { text: string; named: boolean } | null {
  const at = (hour: number, minute: number) => formatTimeOfDay(hour, minute, locale)
  const [minute] = minutes
  const from = at(hours[0], minute)
  const to = at(hours[hours.length - 1], minutes[minutes.length - 1])
  const allDay = hours.length === 24
  const interval = (text: string) => ({ text, named: false })

  if (minutes.length === 1) {
    if (allDay) return interval(t('schedule.times.hourly', { minute: String(minute).padStart(2, '0') }))
    const step = stepOf(hours)
    if (!step || hours.length < 3) return named(t, minutes, hours, locale)
    if (hours[0] === 0 && minute === 0 && hours.length * step === 24) return interval(t('schedule.times.hours', { count: step }))
    if (hours.length === 3) return named(t, minutes, hours, locale)
    return interval(t(step === 1 ? 'schedule.times.hourlyBetween' : 'schedule.times.hoursBetween', { count: step, from, to }))
  }
  const step = stepOf(minutes)
  if (step && minute === 0 && minutes.length * step === 60) {
    if (allDay) return interval(t('schedule.times.minutes', { count: step }))
    if (hours.length === 1 || stepOf(hours) === 1) return interval(t('schedule.times.minutesBetween', { count: step, from, to }))
  }
  return named(t, minutes, hours, locale)
}

function named(t: Translate, minutes: readonly number[], hours: readonly number[], locale: string): { text: string; named: true } | null {
  if (hours.length * minutes.length > MOST_NAMED) return null
  const times = hours.flatMap((hour) => minutes.map((minute) => formatTimeOfDay(hour, minute, locale)))
  return { text: t('schedule.times.clock', { time: listed(times, locale) }), named: true }
}

function withDays(t: Translate, { monthDays, weekdays, months }: CronFields, times: string, locale: string): string | null {
  const everyMonthDay = monthDays.length === 31
  const everyWeekday = weekdays.length === 7
  if (everyMonthDay && everyWeekday) return t('schedule.days.daily', { times })
  if (everyMonthDay) {
    if (isWeekdays(weekdays)) return t('schedule.days.weekdays', { times })
    return t('schedule.days.weekly', { weekday: listed(mondayFirst(weekdays).map((day) => weekdayName(day, locale)), locale), times })
  }
  if (monthDays.length > MOST_NAMED) return null
  const values = { day: listed(monthDays.map((day) => t('schedule.days.ordinal', { day })), locale), times }
  if (months.length < 12) return t('schedule.days.ofMonths', { ...values, months: monthNames(months, locale) })
  return t(monthDays.length === 1 ? 'schedule.days.monthly' : 'schedule.days.monthlyMany', values)
}

const monthNames = (months: readonly number[], locale: string): string =>
  listed(months.map((month) => new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, month - 1, 1)))), locale)

function onlyIn(t: Translate, { monthDays, months }: CronFields, locale: string): string | null {
  if (monthDays.length === 31) return months.length < 12 ? t('schedule.onlyMonths', { months: monthNames(months, locale) }) : null
  const last = monthDays[monthDays.length - 1]
  return months.some((month) => DAYS_EVERY_YEAR[month - 1] < last) ? t('schedule.onlyLongMonths') : null
}
