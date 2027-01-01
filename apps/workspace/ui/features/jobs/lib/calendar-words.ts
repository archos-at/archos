export function weekdayName(weekday: number, locale: string, width: 'long' | 'short' = 'long'): string {
  const reference = new Date(Date.UTC(2024, 0, 7 + clamp(weekday, 0, 6)))
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(reference)
}

export function formatTimeOfDay(hour: number, minute: number, locale: string): string {
  const reference = new Date(Date.UTC(2024, 0, 1, clamp(hour, 0, 23), clamp(minute, 0, 59)))
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(reference)
}

export function mondayFirst(days: readonly number[]): number[] {
  return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
}

export function isWeekdays(days: readonly number[]): boolean {
  return days.length === 5 && days.every((day) => day >= 1 && day <= 5)
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}
