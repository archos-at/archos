'use client'

import type { JSX } from 'react'
import { OFFICE_TIME_ZONE, formatAbsoluteTime, formatRelativeTime } from '@/lib/format'

export function TimeAgo({
  date,
  locale,
  className,
  short = false,
}: {
  date: string
  locale: string
  className?: string
  short?: boolean
}): JSX.Element {
  return (
    // Server and browser read the clock moments apart: hydration keeps the server's words instead of rewriting them.
    <time dateTime={date} title={formatAbsoluteTime(date, locale, OFFICE_TIME_ZONE)} className={className} suppressHydrationWarning>
      {formatRelativeTime(date, locale, undefined, short ? 'short' : 'long')}
    </time>
  )
}
