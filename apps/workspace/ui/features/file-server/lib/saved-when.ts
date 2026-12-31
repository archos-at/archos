import { formatDate, formatRelativeTime } from '@/lib/format'

const RECENTLY_MS = 30 * 24 * 60 * 60 * 1000

export function savedWhen(modified: string, locale: string, now: number = Date.now()): string {
  return now - new Date(modified).getTime() < RECENTLY_MS ? formatRelativeTime(modified, locale, now) : formatDate(modified, locale)
}
