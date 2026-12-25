import { backoffWithJitter } from '@/shared/utils/backoff'
import { PageRequestError } from './page-client'

const ATTEMPTS = 5
const TOO_MANY_REQUESTS = 429
const INSUFFICIENT_STORAGE = 507

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function waitBefore(error: unknown, attempt: number): number | null {
  const backoff = backoffWithJitter(attempt, { baseMs: 500, maxMs: 8_000 })
  if (!(error instanceof PageRequestError)) return error instanceof TypeError ? backoff : null
  if (error.status === TOO_MANY_REQUESTS) return (error.retryAfterSeconds ?? 0) * 1_000 + backoff
  return error.status >= 500 && error.status !== INSUFFICIENT_STORAGE ? backoff : null
}

/** Sends again what failed for a reason that passes: a lost connection, a busy server, too many requests at once. */
export async function sendPersistently<T>(send: () => Promise<T>, wait: (ms: number) => Promise<void> = pause): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send()
    } catch (error) {
      const ms = attempt + 1 < ATTEMPTS ? waitBefore(error, attempt) : null
      if (ms === null) throw error
      await wait(ms)
    }
  }
}
