import { isUuidString } from '@/lib/ids'

export const UPLOAD_KEY_HEADER = 'Idempotency-Key'

/** What every repeat of one sending carries, so it answers with the document the first one made; null for anything but a UUID, which two sendings could share by chance. */
export function uploadKeyIn({ headers }: Pick<Request, 'headers'>): string | null {
  const key = headers.get(UPLOAD_KEY_HEADER)?.trim().toLowerCase()
  return isUuidString(key) ? key : null
}
