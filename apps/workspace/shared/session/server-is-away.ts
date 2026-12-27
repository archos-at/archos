const ANSWERED_FOR_AN_ABSENT_SERVER: ReadonlySet<number> = new Set([502, 503, 504])

/** Next holds a navigation whose request failed, and retries it, but takes any answer for the page's own. */
export function failWhenServerIsAway(answer: Response): Response {
  if (ANSWERED_FOR_AN_ABSENT_SERVER.has(answer.status)) throw new TypeError('Failed to fetch')
  return answer
}
