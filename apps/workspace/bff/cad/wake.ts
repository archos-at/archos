import 'server-only'
import { subscribe } from '@/lib/realtime/hub'

const RECHECK_MS = 3_000

/** Asks `read` until it answers. A wake only shortens the wait: the database is the truth, so a lost wake costs one recheck. */
export async function untilAnswered<T>(
  topic: string,
  read: () => Promise<T | null>,
  options: { waitMs: number; signal?: AbortSignal; recheckMs?: number }
): Promise<T | null> {
  const endsAt = Date.now() + options.waitMs
  let woken = false
  let wake: (() => void) | null = null
  const ring = () => {
    woken = true
    wake?.()
  }
  const release = subscribe(topic, ring)
  options.signal?.addEventListener('abort', ring)
  try {
    for (;;) {
      woken = false
      if (options.signal?.aborted) return null
      const answer = await read()
      const left = endsAt - Date.now()
      if (answer !== null || left <= 0) return answer
      if (woken) continue
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, options.recheckMs ?? RECHECK_MS))
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      wake = null
    }
  } finally {
    options.signal?.removeEventListener('abort', ring)
    release()
  }
}
