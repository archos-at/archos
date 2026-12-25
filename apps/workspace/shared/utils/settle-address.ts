const LOOK_AGAIN_MS = 250

let leavingFrom: string | null = null

export function noteNavigationStart(url: string, type: 'push' | 'replace' | 'traverse'): void {
  const here = window.location.href
  leavingFrom = type === 'push' && new URL(url, here).href !== here ? here : null
}

export const isLeavingPage = (): boolean => leavingFrom === window.location.href

/** Next drops a navigation still under way as soon as the address is replaced, so this waits for a person who is leaving. */
export function settleAddress(replace: () => void): void {
  const from = window.location.href
  const attempt = (): void => {
    if (window.location.href !== from) return
    if (leavingFrom === from) window.setTimeout(attempt, LOOK_AGAIN_MS)
    else replace()
  }
  attempt()
}
