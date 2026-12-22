const LOOK_AGAIN_MS = 250
const COUNTS_AS_LEAVING_MS = 60_000

let started: { from: string; at: number } | null = null

export function noteNavigationStart(url: string, type: 'push' | 'replace' | 'traverse'): void {
  const here = window.location.href
  const leaves = type === 'push' && new URL(url, here).href !== here
  started = leaves ? { from: here, at: Date.now() } : null
}

const isLeaving = (): boolean =>
  started !== null && started.from === window.location.href && Date.now() - started.at < COUNTS_AS_LEAVING_MS

/** Next drops a navigation still under way as soon as the address is replaced, so this waits for a person who is leaving. */
export function settleAddress(replace: () => void): void {
  const from = window.location.href
  const attempt = (): void => {
    if (window.location.href !== from) return
    if (isLeaving()) window.setTimeout(attempt, LOOK_AGAIN_MS)
    else replace()
  }
  attempt()
}
