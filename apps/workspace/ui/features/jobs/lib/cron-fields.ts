export interface CronFields {
  minutes: number[]
  hours: number[]
  monthDays: number[]
  months: number[]
  weekdays: number[]
}

const WEEKDAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

export const span = (from: number, to: number, step = 1): number[] =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step)

/** The values each field of a five-field cron stands for, or null where the fields alone do not say when it runs. */
export function readCronFields(cron: string): CronFields | null {
  const fields = cron.trim().split(/\s+/)
  if (fields.length !== 5) return null
  // With both days set, cron runs on either one, so the fields no longer narrow each other.
  if (fields[2] !== '*' && fields[4] !== '*') return null
  const minutes = valuesOf(fields[0], 0, 59)
  const hours = valuesOf(fields[1], 0, 23)
  const monthDays = valuesOf(fields[2], 1, 31)
  const months = valuesOf(fields[3], 1, 12, (name) => MONTH_NAMES.indexOf(name) + 1)
  const weekdays = valuesOf(fields[4], 0, 7, (name) => WEEKDAY_NAMES.indexOf(name))
  if (!minutes || !hours || !monthDays || !months || !weekdays) return null
  return { minutes, hours, monthDays, months, weekdays: sorted(weekdays.map((day) => day % 7)) }
}

function valuesOf(field: string, min: number, max: number, named: (name: string) => number = () => -1): number[] | null {
  const values: number[] = []
  for (const part of field.split(',')) {
    const match = /^(\*|\w+)(?:-(\w+))?(?:\/(\d+))?$/.exec(part)
    if (!match) return null
    const [, first, last, every] = match
    const number = (text: string) => (/^\d+$/.test(text) ? Number(text) : /^[A-Z]{3}$/i.test(text) ? named(text.toUpperCase()) : -1)
    const from = first === '*' ? min : number(first)
    const to = last ? number(last) : first === '*' || every ? max : from
    const step = every ? Number(every) : 1
    if ((first === '*' && last) || step < 1 || !Number.isSafeInteger(step) || from < min || to > max || from > to) return null
    values.push(...span(from, to, step))
  }
  return sorted(values)
}

const sorted = (values: readonly number[]): number[] => [...new Set(values)].sort((a, b) => a - b)

/** The step of evenly spaced values, or null. */
export function stepOf(values: readonly number[]): number | null {
  if (values.length < 2) return null
  const step = values[1] - values[0]
  return values.every((value, index) => index === 0 || value - values[index - 1] === step) ? step : null
}
