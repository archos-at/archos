import { UPLOAD_SCREENED_CODE } from '@/lib/upload-screening/name-stop'

const REASONS = {
  'in-review': 'inReview',
  'open-draft': 'openDraft',
  archived: 'archived',
  held: 'held',
  busy: 'busy',
  page_left_open: 'leftOpen',
} as const

export type PageRefusal = (typeof REASONS)[keyof typeof REASONS] | 'noRight' | 'gone' | 'screened'

const isReason = (reason: unknown): reason is keyof typeof REASONS => typeof reason === 'string' && Object.hasOwn(REASONS, reason)

/** Why the server did not write a page, or null when nobody refused and it simply failed. */
export function pageRefusal(status: number, body: unknown): PageRefusal | null {
  const { code, details } = (body ?? {}) as { code?: unknown; details?: { reason?: unknown } | null }
  if (status === 403) return 'noRight'
  if (status === 404) return 'gone'
  if (status === 422 && code === UPLOAD_SCREENED_CODE) return 'screened'
  return isReason(details?.reason) ? REASONS[details.reason] : null
}
