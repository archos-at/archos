import { v5 as uuidv5 } from 'uuid'

export const DEFAULT_MAX_PAGES = 3
export const MAX_PAGES_CEILING = 10
export const DEFAULT_DELAY_SECONDS = 120
const MAX_DELAY_SECONDS = 3600

export function revisionNoticeId(newerId: string, olderId: string): string {
  return uuidv5(`grid:revision-notice:${newerId}:${olderId}`, uuidv5.URL)
}

export function revisionNoticeMessageId(noticeId: string): string {
  return uuidv5(`grid:revision-notice-message:${noticeId}`, uuidv5.URL)
}

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(raw ?? '', 10)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function maxNoticePages(env: Record<string, string | undefined> = process.env): number {
  return boundedInt(env.REVISION_NOTICE_MAX_PAGES, DEFAULT_MAX_PAGES, 1, MAX_PAGES_CEILING)
}

export function noticeDelaySeconds(env: Record<string, string | undefined> = process.env): number {
  return boundedInt(env.REVISION_NOTICE_DELAY_SECONDS, DEFAULT_DELAY_SECONDS, 0, MAX_DELAY_SECONDS)
}
