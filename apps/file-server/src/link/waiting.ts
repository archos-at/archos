import { setTimeout as sleep } from 'node:timers/promises'

const FIRST_MS = 1_000
export const LONGEST_WAIT_MS = 20_000

/** Each try waits up to twice as long, at random, so that every office does not come back in the same second. `atLeastMs` is what the other side asked for. */
export function waitBefore(attempt: number, atLeastMs: number | null = null, random: () => number = Math.random): number {
  const usual = Math.min(LONGEST_WAIT_MS, FIRST_MS * 2 ** Math.min(attempt, 16))
  const least = Math.min(LONGEST_WAIT_MS / 2, atLeastMs ?? usual / 2)
  const most = Math.max(usual, least * 2)
  return Math.round(least + random() * (most - least))
}

/** Resolves after `ms`, or at once when `signal` aborts. */
export async function pause(ms: number, signal: AbortSignal): Promise<void> {
  await sleep(Math.max(0, ms), undefined, { signal }).catch(() => {})
}
