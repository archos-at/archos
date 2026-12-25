'use client'

import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent } from 'react'

import { Arrival } from '@/components/motion/height-arrival'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { calendarDaySchema } from '@/lib/calendar-day'
import { localCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'

type Part = 'day' | 'month' | 'year'

/** `next`: a day typed without a year is the next such day, today included. `required`: it is asked for its year. */
export type YearRule = 'next' | 'required'

export interface DateInputProps {
  value: string
  onChange: (value: string) => void
  year?: YearRule
  required?: boolean
  disabled?: boolean
  placeholderPrefix?: string
  id?: string
  className?: string
  'aria-label'?: string
  min?: string
  max?: string
  'data-testid'?: string
}

interface Pattern {
  order: Part[]
  separator: string
}

export function datePattern(locale: string): Pattern {
  const parts = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).formatToParts(
    new Date(Date.UTC(2026, 10, 27))
  )
  const order = parts.flatMap((part) => (part.type === 'day' || part.type === 'month' || part.type === 'year' ? [part.type] : []))
  const separator = parts.find((part) => part.type === 'literal')?.value ?? '.'
  return { order: order.length === 3 ? order : ['day', 'month', 'year'], separator }
}

export function formatDateValue(value: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return ''
  const { order, separator } = datePattern(locale)
  const byPart: Record<Part, string> = { year: match[1], month: match[2], day: match[3] }
  return order.map((part) => byPart[part]).join(separator)
}

export type DateProblem = 'noSuchDay' | 'noYear' | 'notADate'
export type DateReading = { day: string } | { problem: DateProblem }

const LEAP_CYCLE_YEARS = 8

const calendarDay = (year: number, month: number, day: number): string | null => {
  const text = [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
  return calendarDaySchema.safeParse(text).success ? text : null
}

function nextSuchDay(month: number, day: number, today: string): string | null {
  const thisYear = Number(today.slice(0, 4))
  for (let year = thisYear; year <= thisYear + LEAP_CYCLE_YEARS; year += 1) {
    const candidate = calendarDay(year, month, day)
    if (candidate && candidate >= today) return candidate
  }
  return null
}

const SELF_ORDERED_WRITINGS: ReadonlyArray<{ written: RegExp; order: Part[] }> = [
  { written: /^\d{4}-\d{1,2}-\d{1,2}$/, order: ['year', 'month', 'day'] },
  { written: /^\d{1,2}\.\d{1,2}(\.\d*)?$/, order: ['day', 'month', 'year'] },
]

const writtenOrder = (text: string): Part[] | null => SELF_ORDERED_WRITINGS.find(({ written }) => written.test(text))?.order ?? null

export function readDateText(text: string, locale: string, { year: rule = 'required', today = localCalendarDay() }: { year?: YearRule; today?: string } = {}): DateReading {
  const trimmed = text.trim()
  if (trimmed === '') return { day: '' }
  const order = writtenOrder(trimmed) ?? datePattern(locale).order
  if (/[^\d\s./-]/.test(trimmed)) return { problem: 'notADate' }
  const numbers = splitDigitsOnly(trimmed, order) ?? trimmed.split(/\D+/).filter(Boolean)
  const yearless = numbers.length === 2
  const named = yearless ? order.filter((part) => part !== 'year') : order
  if (numbers.length !== named.length) return { problem: 'notADate' }
  const typed = Object.fromEntries(named.map((part, index) => [part, numbers[index]])) as Record<Part, string>
  if (typed.day.length > 2 || typed.month.length > 2) return { problem: 'notADate' }
  const month = Number(typed.month)
  const day = Number(typed.day)
  if (yearless) {
    const next = nextSuchDay(month, day, today)
    if (!next) return { problem: 'noSuchDay' }
    return rule === 'next' ? { day: next } : { problem: 'noYear' }
  }
  if (typed.year.length !== 2 && typed.year.length !== 4) return { problem: 'notADate' }
  const year = typed.year.length === 2 ? 2000 + Number(typed.year) : Number(typed.year)
  if (year < 1000) return { problem: 'notADate' }
  const read = calendarDay(year, month, day)
  return read ? { day: read } : { problem: 'noSuchDay' }
}

const PART_DIGITS: Record<Part, number> = { day: 2, month: 2, year: 4 }

function splitDigitsOnly(text: string, order: Part[]): string[] | null {
  if (!/^\d+$/.test(text)) return null
  const yearDigits = text.length === 8 ? 4 : text.length === 6 ? 2 : null
  if (yearDigits === null) return null
  let at = 0
  return order.map((part) => {
    const length = part === 'year' ? yearDigits : PART_DIGITS[part]
    const piece = text.slice(at, at + length)
    at += length
    return piece
  })
}

const DATE_SEPARATORS = ['.', '-', '/']

const onlyDigitsAndSeparator = (text: string, separator: string): boolean => text.split(separator).every((part) => /^\d*$/.test(part))

export function maskDateDraft(previous: string, next: string, { order, separator }: Pattern): string {
  if (next.length !== previous.length + 1 || !next.startsWith(previous)) return next
  const typed = next.slice(-1)
  if (typed === separator) return previous.endsWith(separator) || previous === '' ? previous : next
  if (DATE_SEPARATORS.includes(typed)) return onlyDigitsAndSeparator(previous, separator) ? `${previous.replaceAll(separator, '')}${typed}` : next
  if (!/\d/.test(typed)) return next
  const parts = previous.split(separator)
  const index = parts.length - 1
  const part = order[index]
  if (!part || index >= order.length - 1 || !/^\d*$/.test(parts[index] ?? '')) return next
  const width = PART_DIGITS[part]
  const current = (parts[index] ?? '') + typed
  if (current.length === width) return `${next}${separator}`
  if (current.length > width) return `${previous}${separator}${typed}`
  return next
}

/** A date typed as the reader's language writes it. While the text is no date, the field is invalid and its form cannot be sent. */
export function DateInput({ value, onChange, year = 'required', required = false, placeholderPrefix, id, className, min, max, ...rest }: DateInputProps): JSX.Element {
  const t = useTranslations(commonCopy)
  const { locale } = useLocale()
  const errorId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(() => formatDateValue(value, locale))
  const [shown, setShown] = useState({ value, locale })
  const [complains, setComplains] = useState(false)
  if (shown.value !== value || shown.locale !== locale) {
    setShown({ value, locale })
    setDraft(formatDateValue(value, locale))
    setComplains(false)
  }
  const pattern = datePattern(locale)
  const shape = pattern.order.map((part) => t(`dateInput.${part}`)).join(pattern.separator)
  const reading = readDateText(draft, locale, { year })

  const problemOf = (): string | null => {
    if ('problem' in reading) return t(`dateInput.${reading.problem}`, { typed: draft.trim(), shape })
    if (reading.day === '' || reading.day === value) return null
    if (min !== undefined && reading.day < min) return t('dateInput.tooEarly', { day: formatDateValue(min, locale) })
    if (max !== undefined && reading.day > max) return t('dateInput.tooLate', { day: formatDateValue(max, locale) })
    return null
  }
  const problem = problemOf()
  useEffect(() => {
    input.current?.setCustomValidity(problem ?? '')
  }, [problem])

  const commit = (): void => {
    if (problem !== null || 'problem' in reading) {
      setComplains(true)
      return
    }
    const day = reading.day === '' && required ? value : reading.day
    setComplains(false)
    setDraft(formatDateValue(day, locale))
    if (day !== value) onChange(day)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    }
  }
  const complaint = complains ? problem : null
  return (
    <>
      <Input
        ref={input}
        id={id}
        className={cn('tabular-nums', className)}
        inputMode="numeric"
        autoComplete="off"
        placeholder={[placeholderPrefix, shape].filter(Boolean).join(' ')}
        value={draft}
        aria-invalid={complaint !== null || undefined}
        aria-describedby={complaint !== null ? errorId : undefined}
        onChange={(event) => {
          setDraft(maskDateDraft(draft, event.target.value, pattern))
          setComplains(false)
        }}
        onBlur={commit}
        onKeyDown={onKeyDown}
        onInvalid={(event) => {
          event.preventDefault()
          setComplains(true)
          event.currentTarget.focus()
        }}
        {...rest}
      />
      <Arrival>
        {complaint !== null && (
          <FieldError id={errorId} data-testid={rest['data-testid'] && `${rest['data-testid']}-error`}>
            {complaint}
          </FieldError>
        )}
      </Arrival>
    </>
  )
}

/** For a press outside a form: true when every field in there can be read, otherwise the first that cannot says why. */
export const everyFieldReads = (within: HTMLElement | null): boolean =>
  [...(within?.querySelectorAll('input') ?? [])].every((field) => field.reportValidity())
