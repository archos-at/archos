import { createHmac, randomBytes } from 'node:crypto'
import type { UserSession } from '@/lib/auth/types'

const PROCESS_KEY = randomBytes(32)

export function memberSubject(session: Pick<UserSession, 'organizationId' | 'userId'>): string {
  return `${session.organizationId ?? 'no-org'}:${session.userId}`
}

/** Counts a caller by its address without keeping it: a keyed hash whose key lives only as long as this process. */
export function unlinkableClient(address: string): string {
  return `client:${createHmac('sha256', PROCESS_KEY).update(address).digest('base64url').slice(0, 22)}`
}
