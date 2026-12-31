'use client'

import { useEffect, useState, type JSX } from 'react'
import { OFFICE_TIME_ZONE, formatAbsoluteTime } from '@/lib/format'
import { useTranslations } from '@/i18n'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'

const dayKey = (date: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: OFFICE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

const dayBefore = (key: string): string => {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10)
}

/** A list's time, short as a mail program's: „10:48“ today, „gestern“, then „13.11.“. The full time is its title. */
export function ListTime({ date, locale }: { date: string; locale: string }): JSX.Element {
  const t = useTranslations(inboundMailCopy)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 5 * 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const at = new Date(date)
  const full = formatAbsoluteTime(date, locale, OFFICE_TIME_ZONE)
  let text = new Intl.DateTimeFormat(locale, { timeZone: OFFICE_TIME_ZONE, day: '2-digit', month: '2-digit' }).format(at)
  if (dayKey(at) === dayKey(new Date(now))) text = new Intl.DateTimeFormat(locale, { timeZone: OFFICE_TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(at)
  else if (dayKey(at) === dayBefore(dayKey(new Date(now)))) text = t('row.yesterday')
  return (
    // Server and browser read the clock moments apart: hydration keeps the server's words instead of rewriting them.
    <time dateTime={date} title={full} className="text-muted-foreground shrink-0 text-xs tabular-nums" data-testid="inbound-mail-row-time" suppressHydrationWarning>
      {text}
    </time>
  )
}
